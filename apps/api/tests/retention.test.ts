import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from 'vitest';
import { createDb, schema } from '@lexia/db';
import { and, eq, inArray } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { runRetention, RETENTION } from '../src/privacy/retention.js';
import type { ExternalStores } from '../src/privacy/erasure.js';

const db = createDb(process.env.DATABASE_URL ?? '');
const NOW = new Date('2026-12-08T03:00:00Z');
const DAY = 24 * 60 * 60 * 1000;
const daysAgo = (n: number) => new Date(NOW.getTime() - n * DAY);
const RUN = `retention-${Date.now()}`;

const stores = {
  deleteUploads: vi.fn(),
  deleteVectors: vi.fn(),
  deleteTraces: vi.fn(),
  purgeTracesBefore: vi.fn(),
} satisfies Record<keyof ExternalStores, ReturnType<typeof vi.fn>>;

const userId = `${RUN}-user`;

describe('Purga por plazo (SPEC 07)', () => {
  beforeAll(async () => {
    await db.insert(schema.users).values({ id: userId, email: `${RUN}@lexia.local` });
  });

  afterAll(async () => {
    await db.delete(schema.users).where(eq(schema.users.id, userId));
    await db.delete(schema.pendingErasures).where(eq(schema.pendingErasures.userId, `${RUN}-gone`));
    await db.delete(schema.auditLog).where(eq(schema.auditLog.targetId, `${RUN}-gone`));
  });

  beforeEach(() => {
    for (const fn of Object.values(stores)) fn.mockReset().mockResolvedValue(undefined);
    stores.purgeTracesBefore.mockResolvedValue(3);
  });

  it('los plazos son 1 año para el audit log y 90 días para las trazas', () => {
    expect(RETENTION).toEqual({ auditLogDays: 365, traceDays: 90, expiredAuthGraceDays: 1 });
  });

  it('borra el audit log de hace más de un año y conserva el reciente', async () => {
    const [old, recent] = await db
      .insert(schema.auditLog)
      .values([
        { actorType: 'system', surface: 'web', action: `${RUN}-old`, createdAt: daysAgo(366) },
        { actorType: 'system', surface: 'web', action: `${RUN}-recent`, createdAt: daysAgo(1) },
      ])
      .returning();

    const result = await runRetention(NOW, { db, stores });

    const left = await db
      .select({ id: schema.auditLog.id })
      .from(schema.auditLog)
      .where(inArray(schema.auditLog.id, [old!.id, recent!.id]));
    expect(left.map((r) => r.id)).toEqual([recent!.id]);
    expect(result.auditLog).toBeGreaterThanOrEqual(1);
  });

  it('borra sesiones y verificaciones caducadas hace más de un día y conserva las vigentes', async () => {
    const ids = { expired: randomUUID(), valid: randomUUID(), justExpired: randomUUID() };
    await db.insert(schema.sessions).values([
      { id: ids.expired, userId, token: `${RUN}-t1`, expiresAt: daysAgo(2) },
      {
        id: ids.justExpired,
        userId,
        token: `${RUN}-t2`,
        expiresAt: new Date(NOW.getTime() - 60_000),
      },
      { id: ids.valid, userId, token: `${RUN}-t3`, expiresAt: daysAgo(-7) },
    ]);
    await db.insert(schema.verifications).values([
      { id: `${RUN}-v1`, identifier: RUN, value: 'x', expiresAt: daysAgo(2) },
      { id: `${RUN}-v2`, identifier: RUN, value: 'y', expiresAt: daysAgo(-1) },
    ]);

    await runRetention(NOW, { db, stores });

    const sessions = await db
      .select({ id: schema.sessions.id })
      .from(schema.sessions)
      .where(eq(schema.sessions.userId, userId));
    expect(sessions.map((s) => s.id).sort()).toEqual([ids.justExpired, ids.valid].sort());
    const verifications = await db
      .select({ id: schema.verifications.id })
      .from(schema.verifications)
      .where(eq(schema.verifications.identifier, RUN));
    expect(verifications.map((v) => v.id)).toEqual([`${RUN}-v2`]);
  });

  it('borra en Langfuse las trazas de hace más de 90 días', async () => {
    const result = await runRetention(NOW, { db, stores });

    expect(stores.purgeTracesBefore).toHaveBeenCalledWith(daysAgo(90));
    expect(result.traces).toBe(3);
  });

  it('reintenta los borrados pendientes: si el almacén responde, quita la fila', async () => {
    const gone = `${RUN}-gone`;
    await db.insert(schema.pendingErasures).values({ userId: gone, store: 'uploads', attempts: 1 });

    const result = await runRetention(NOW, { db, stores });

    expect(stores.deleteUploads).toHaveBeenCalledWith(gone);
    expect(
      await db.select().from(schema.pendingErasures).where(eq(schema.pendingErasures.userId, gone)),
    ).toHaveLength(0);
    expect(result.erasuresCompleted).toBeGreaterThanOrEqual(1);
  });

  it('si el reintento falla suma un intento, y al quinto lo audita como atascado', async () => {
    const gone = `${RUN}-gone`;
    await db
      .insert(schema.pendingErasures)
      .values({ userId: gone, store: 'traces', attempts: 4, lastError: 'antes' });
    stores.deleteTraces.mockRejectedValue(new Error('Langfuse caído'));

    await runRetention(NOW, { db, stores });

    const [row] = await db
      .select()
      .from(schema.pendingErasures)
      .where(
        and(eq(schema.pendingErasures.userId, gone), eq(schema.pendingErasures.store, 'traces')),
      );
    expect(row!.attempts).toBe(5);
    expect(row!.lastError).toContain('Langfuse caído');
    const stuck = await db
      .select()
      .from(schema.auditLog)
      .where(and(eq(schema.auditLog.action, 'erasure.stuck'), eq(schema.auditLog.targetId, gone)));
    expect(stuck).toHaveLength(1);
    expect(stuck[0]!.details).toEqual({ store: 'traces', attempts: 5 });
  });

  it('un almacén caído no impide el resto de la purga', async () => {
    stores.purgeTracesBefore.mockRejectedValue(new Error('Langfuse caído'));
    const [old] = await db
      .insert(schema.auditLog)
      .values({
        actorType: 'system',
        surface: 'web',
        action: `${RUN}-old2`,
        createdAt: daysAgo(400),
      })
      .returning();

    const result = await runRetention(NOW, { db, stores });

    expect(result.errors).toEqual([expect.stringContaining('Langfuse caído')]);
    expect(
      await db.select().from(schema.auditLog).where(eq(schema.auditLog.id, old!.id)),
    ).toHaveLength(0);
  });
});
