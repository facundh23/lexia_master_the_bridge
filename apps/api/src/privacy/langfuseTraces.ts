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
