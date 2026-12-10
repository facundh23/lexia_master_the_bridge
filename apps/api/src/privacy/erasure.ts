import { eq, sql } from 'drizzle-orm';
import { schema, type Database } from '@lexia/db';

/** Almacenes fuera de PostgreSQL con datos de un usuario (SPEC 07). */
export const ERASURE_STORES = ['uploads', 'vectors', 'traces'] as const;
export type ErasureStore = (typeof ERASURE_STORES)[number];

export interface ExternalStores {
  /** MinIO: todos los objetos con el prefijo `<userId>/`. */
  deleteUploads(userId: string): Promise<void>;
  /** Chroma: los vectores con metadato `userId`. */
  deleteVectors(userId: string): Promise<void>;
  /** Langfuse: las trazas con ese `userId`. */
  deleteTraces(userId: string): Promise<void>;
  /** Langfuse: las trazas anteriores al corte. Devuelve cuántas borró. */
  purgeTracesBefore(cutoff: Date): Promise<number>;
}

export function eraseFromStore(
  stores: ExternalStores,
  store: ErasureStore,
  userId: string,
): Promise<void> {
  switch (store) {
    case 'uploads':
      return stores.deleteUploads(userId);
    case 'vectors':
      return stores.deleteVectors(userId);
    case 'traces':
      return stores.deleteTraces(userId);
  }
}

export function errorMessage(err: unknown): string {
  return (err instanceof Error ? err.message : String(err)).slice(0, 500);
}

/**
 * Borra la cuenta. Primero PostgreSQL (la cascada se lleva el resto de tablas): si falla,
 * no se toca nada más. Después cada almacén externo por separado; el que falle queda en
 * `pending_erasures` y lo reintenta el worker de retención. La persona ya no puede entrar
 * aunque quede algo pendiente.
 */
export async function eraseAccount(
  db: Database,
  userId: string,
  stores: ExternalStores,
): Promise<{ pending: ErasureStore[] }> {
  await db.delete(schema.users).where(eq(schema.users.id, userId));

  const pending: ErasureStore[] = [];
  for (const store of ERASURE_STORES) {
    try {
      await eraseFromStore(stores, store, userId);
    } catch (err) {
      pending.push(store);
      await db
        .insert(schema.pendingErasures)
        .values({ userId, store, lastError: errorMessage(err) })
        .onConflictDoUpdate({
          target: [schema.pendingErasures.userId, schema.pendingErasures.store],
          set: {
            attempts: sql`${schema.pendingErasures.attempts} + 1`,
            lastError: errorMessage(err),
            updatedAt: new Date(),
          },
        });
    }
  }

  // Sin datos personales: el id ya no apunta a nadie y solo se anotan los almacenes pendientes.
  await db.insert(schema.auditLog).values({
    actorType: 'user',
    actorId: userId,
    surface: 'web',
    action: 'account.deleted',
    targetType: 'user',
    targetId: userId,
    details: { pending },
  });

  return { pending };
}
