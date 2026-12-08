import { sql } from 'drizzle-orm';
import type { Database } from '@lexia/db';

/**
 * Borra trazas de Langfuse v2 directamente en su base de datos (SPEC 07): la v2 no tiene API
 * de borrado (DELETE /api/public/traces → 405). Las tablas hijas apuntan a `traces` por
 * `trace_id` sin clave foránea, así que no hay cascada: se borran a mano en una transacción.
 * Si Langfuse se actualiza a una versión con API de borrado, esta función es lo único que cambia.
 */
const CHILD_TABLES = [
  'observations',
  'scores',
  'trace_media',
  'observation_media',
  'dataset_run_items',
] as const;

/**
 * El proyecto de Langfuse en el que escribe la app es el de su clave pública. No se usa un id
 * fijo: el de `LANGFUSE_INIT_PROJECT_ID` solo vale si Langfuse se inicializó con él, y un id
 * equivocado borraría cero trazas sin avisar. Si la clave no existe, falla.
 */
export async function resolveLangfuseProjectId(
  db: Database,
  publicKey: string,
  schemaName = 'public',
): Promise<string> {
  const rows = await db.execute<{ project_id: string }>(
    sql`SELECT project_id FROM ${sql.identifier(schemaName)}.api_keys WHERE public_key = ${publicKey}`,
  );
  const projectId = rows[0]?.project_id;
  if (!projectId) throw new Error('Langfuse: la clave pública no existe en su base de datos');
  return projectId;
}

export type TraceFilter = { userId: string } | { before: Date };

export async function deleteLangfuseTraces(
  db: Database,
  filter: TraceFilter,
  options: { projectId: string; schemaName?: string },
): Promise<number> {
  const s = sql.identifier(options.schemaName ?? 'public');
  const where =
    'userId' in filter
      ? sql`project_id = ${options.projectId} AND user_id = ${filter.userId}`
      : sql`project_id = ${options.projectId} AND "timestamp" < ${filter.before.toISOString()}`;
  const traceIds = sql`SELECT id FROM ${s}.traces WHERE ${where}`;

  return db.transaction(async (tx) => {
    for (const table of CHILD_TABLES) {
      await tx.execute(
        sql`DELETE FROM ${s}.${sql.identifier(table)} WHERE project_id = ${options.projectId} AND trace_id IN (${traceIds})`,
      );
    }
    const deleted = await tx.execute(sql`DELETE FROM ${s}.traces WHERE ${where} RETURNING id`);
    return deleted.length;
  });
}
