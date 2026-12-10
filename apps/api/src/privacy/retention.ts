import { eq, lt, sql } from 'drizzle-orm';
import { schema, type Database } from '@lexia/db';
import {
  ERASURE_STORES,
  eraseFromStore,
  errorMessage,
  type ErasureStore,
  type ExternalStores,
} from './erasure.js';

/**
 * Plazos de conservación (SPEC 07). La política de privacidad, la DPIA y el registro de
 * actividades citan estos mismos números; un test comprueba que coinciden.
 */
export const RETENTION = {
  /** Audit log: investigar incidentes (art. 32 RGPD). */
  auditLogDays: 365,
  /** Trazas de Langfuse: depurar y medir calidad sobre datos recientes. */
  traceDays: 90,
  /** Sesiones y verificaciones: se borran al día siguiente de caducar. */
  expiredAuthGraceDays: 1,
} as const;

/** Al llegar a este número de intentos, el borrado pendiente se audita para que lo mire un admin. */
export const MAX_ERASURE_ATTEMPTS = 5;

const DAY_MS = 24 * 60 * 60 * 1000;

export interface RetentionResult {
  auditLog: number;
  sessions: number;
  verifications: number;
  traces: number;
  erasuresCompleted: number;
  errors: string[];
}

/**
 * Purga diaria. Cada paso es independiente: si uno falla (p. ej. Langfuse caído),
 * se anota el error y se sigue con los demás.
 */
export async function runRetention(
  now: Date,
  deps: { db: Database; stores: ExternalStores },
): Promise<RetentionResult> {
  const { db, stores } = deps;
  const before = (days: number) => new Date(now.getTime() - days * DAY_MS);
  const result: RetentionResult = {
    auditLog: 0,
    sessions: 0,
    verifications: 0,
    traces: 0,
    erasuresCompleted: 0,
    errors: [],
  };

  async function step(name: string, fn: () => Promise<void>) {
    try {
      await fn();
    } catch (err) {
      result.errors.push(`${name}: ${errorMessage(err)}`);
    }
  }

  await step('audit_log', async () => {
    const rows = await db
      .delete(schema.auditLog)
      .where(lt(schema.auditLog.createdAt, before(RETENTION.auditLogDays)))
      .returning({ id: schema.auditLog.id });
    result.auditLog = rows.length;
  });

  await step('sessions', async () => {
    const rows = await db
      .delete(schema.sessions)
      .where(lt(schema.sessions.expiresAt, before(RETENTION.expiredAuthGraceDays)))
      .returning({ id: schema.sessions.id });
    result.sessions = rows.length;
  });

  await step('verifications', async () => {
    const rows = await db
      .delete(schema.verifications)
      .where(lt(schema.verifications.expiresAt, before(RETENTION.expiredAuthGraceDays)))
      .returning({ id: schema.verifications.id });
    result.verifications = rows.length;
  });

  await step('traces', async () => {
    result.traces = await stores.purgeTracesBefore(before(RETENTION.traceDays));
  });

  await step('pending_erasures', async () => {
    const pending = await db.select().from(schema.pendingErasures);
    for (const row of pending) {
      const store = row.store as ErasureStore;
      if (!ERASURE_STORES.includes(store)) continue;
      try {
        await eraseFromStore(stores, store, row.userId);
        await db.delete(schema.pendingErasures).where(eq(schema.pendingErasures.id, row.id));
        result.erasuresCompleted++;
      } catch (err) {
        const attempts = row.attempts + 1;
        await db
          .update(schema.pendingErasures)
          .set({
            attempts: sql`${schema.pendingErasures.attempts} + 1`,
            lastError: errorMessage(err),
            updatedAt: now,
          })
          .where(eq(schema.pendingErasures.id, row.id));
        if (attempts === MAX_ERASURE_ATTEMPTS) {
          await db.insert(schema.auditLog).values({
            actorType: 'system',
            surface: 'worker',
            action: 'erasure.stuck',
            targetType: 'user',
            targetId: row.userId,
            details: { store, attempts },
          });
        }
      }
    }
  });

  return result;
}
