import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { createDb } from '@lexia/db';
import { sql } from 'drizzle-orm';
import { deleteLangfuseTraces, resolveLangfuseProjectId } from '../src/privacy/langfuseTraces.js';

// Réplica mínima de las tablas de Langfuse v2 en un esquema propio de la BD de tests, para que
// la CI (que no tiene Langfuse) pruebe el SQL. La prueba contra el contenedor real es el paso 6.
const db = createDb(process.env.DATABASE_URL ?? '');
const SCHEMA = `lf_fixture_${Date.now()}`;
const s = sql.identifier(SCHEMA);
const CHILDREN = [
  'observations',
  'scores',
  'trace_media',
  'observation_media',
  'dataset_run_items',
];
const PROJECT = 'lexia-core';
const OLD = new Date('2026-01-01T00:00:00Z');
const RECENT = new Date('2026-12-01T00:00:00Z');

async function insertTrace(id: string, projectId: string, userId: string, ts: Date) {
  await db.execute(
    sql`INSERT INTO ${s}.traces (id, project_id, user_id, "timestamp") VALUES (${id}, ${projectId}, ${userId}, ${ts.toISOString()})`,
  );
  for (const t of CHILDREN) {
    await db.execute(
      sql`INSERT INTO ${s}.${sql.identifier(t)} (id, project_id, trace_id) VALUES (${`${t}-${id}`}, ${projectId}, ${id})`,
    );
  }
}

async function remaining(): Promise<{ traces: string[]; children: string[] }> {
  const traces = await db.execute<{ id: string }>(sql`SELECT id FROM ${s}.traces ORDER BY id`);
  const children: string[] = [];
  for (const t of CHILDREN) {
    const rows = await db.execute<{ trace_id: string }>(
      sql`SELECT trace_id FROM ${s}.${sql.identifier(t)}`,
    );
    children.push(...rows.map((r) => `${t}:${r.trace_id}`));
  }
  return { traces: traces.map((r) => r.id), children: children.sort() };
}

const childrenOf = (...ids: string[]) =>
  CHILDREN.flatMap((t) => ids.map((id) => `${t}:${id}`)).sort();

describe('Borrado de trazas en la base de datos de Langfuse v2 (SPEC 07)', () => {
  beforeAll(async () => {
    await db.execute(sql`CREATE SCHEMA ${s}`);
    await db.execute(
      sql`CREATE TABLE ${s}.traces (id text PRIMARY KEY, project_id text NOT NULL, user_id text, "timestamp" timestamptz NOT NULL)`,
    );
    for (const t of CHILDREN) {
      await db.execute(
        sql`CREATE TABLE ${s}.${sql.identifier(t)} (id text PRIMARY KEY, project_id text NOT NULL, trace_id text)`,
      );
    }
    await db.execute(
      sql`CREATE TABLE ${s}.api_keys (id text PRIMARY KEY, public_key text NOT NULL, project_id text NOT NULL)`,
    );
    await db.execute(
      sql`INSERT INTO ${s}.api_keys (id, public_key, project_id) VALUES ('k1', 'pk-lexia', ${PROJECT})`,
    );
  });

  it('obtiene el proyecto a partir de la clave pública con la que escribe la app', async () => {
    expect(await resolveLangfuseProjectId(db, 'pk-lexia', SCHEMA)).toBe(PROJECT);
  });

  it('si la clave no existe falla, en vez de borrar cero trazas sin avisar', async () => {
    await expect(resolveLangfuseProjectId(db, 'pk-desconocida', SCHEMA)).rejects.toThrow(
      /clave pública/,
    );
  });

  afterAll(async () => {
    await db.execute(sql`DROP SCHEMA ${s} CASCADE`);
  });

  beforeEach(async () => {
    for (const t of ['traces', ...CHILDREN])
      await db.execute(sql`DELETE FROM ${s}.${sql.identifier(t)}`);
    await insertTrace('a-old', PROJECT, 'user-a', OLD);
    await insertTrace('a-new', PROJECT, 'user-a', RECENT);
    await insertTrace('b-old', PROJECT, 'user-b', OLD);
    await insertTrace('otro-proyecto', 'otro', 'user-a', OLD);
  });

  it('por usuario: borra sus trazas y las tablas hijas, y nada más', async () => {
    const n = await deleteLangfuseTraces(
      db,
      { userId: 'user-a' },
      { projectId: PROJECT, schemaName: SCHEMA },
    );

    expect(n).toBe(2);
    const left = await remaining();
    expect(left.traces).toEqual(['b-old', 'otro-proyecto']);
    expect(left.children).toEqual(childrenOf('b-old', 'otro-proyecto'));
  });

  it('por fecha: borra las anteriores al corte y conserva las recientes y las de otro proyecto', async () => {
    const n = await deleteLangfuseTraces(
      db,
      { before: new Date('2026-06-01T00:00:00Z') },
      { projectId: PROJECT, schemaName: SCHEMA },
    );

    expect(n).toBe(2);
    const left = await remaining();
    expect(left.traces).toEqual(['a-new', 'otro-proyecto']);
    expect(left.children).toEqual(childrenOf('a-new', 'otro-proyecto'));
  });
});
