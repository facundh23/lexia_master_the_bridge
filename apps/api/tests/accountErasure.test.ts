import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { createDb, schema } from '@lexia/db';
import { and, eq } from 'drizzle-orm';

// Los almacenes externos (MinIO, Chroma, Langfuse) se sustituyen por dobles: aquí se prueba
// el orden del borrado y la cola de pendientes, no los clientes.
const stores = vi.hoisted(() => ({
  deleteUploads: vi.fn(),
  deleteVectors: vi.fn(),
  deleteTraces: vi.fn(),
  purgeTracesBefore: vi.fn(),
}));
vi.mock('../src/privacy/stores.js', () => ({ getExternalStores: () => stores }));

const { buildServer } = await import('../src/server.js');
const { eraseAccount } = await import('../src/privacy/erasure.js');

const db = createDb(process.env.DATABASE_URL ?? '');
const PREFIX = `erasure-${Date.now()}`;

async function signUp(app: FastifyInstance, email: string) {
  const res = await app.inject({
    method: 'POST',
    url: '/api/auth/sign-up/email',
    payload: { email, password: 'TestPassword123!', name: 'Erasure', acceptedLegal: true },
  });
  const setCookie = res.headers['set-cookie'];
  const cookie = Array.isArray(setCookie) ? setCookie[0]! : (setCookie ?? '');
  const [user] = await db.select().from(schema.users).where(eq(schema.users.email, email));
  return { cookie, userId: user!.id };
}

describe('Borrado completo de la cuenta (SPEC 07)', () => {
  let app: FastifyInstance;

  beforeAll(async () => {
    app = await buildServer();
    await app.ready();
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(() => {
    for (const fn of Object.values(stores)) fn.mockReset().mockResolvedValue(undefined);
  });

  it('borra la cuenta y los datos de MinIO, Chroma y Langfuse, y lo audita', async () => {
    const { cookie, userId } = await signUp(app, `${PREFIX}-ok@lexia.local`);

    const res = await app.inject({
      method: 'DELETE',
      url: '/api/me/account',
      headers: { cookie },
    });

    expect(res.statusCode).toBe(204);
    expect(await db.select().from(schema.users).where(eq(schema.users.id, userId))).toHaveLength(0);
    expect(stores.deleteUploads).toHaveBeenCalledWith(userId);
    expect(stores.deleteVectors).toHaveBeenCalledWith(userId);
    expect(stores.deleteTraces).toHaveBeenCalledWith(userId);
    expect(
      await db
        .select()
        .from(schema.pendingErasures)
        .where(eq(schema.pendingErasures.userId, userId)),
    ).toHaveLength(0);

    const [audit] = await db
      .select()
      .from(schema.auditLog)
      .where(
        and(eq(schema.auditLog.action, 'account.deleted'), eq(schema.auditLog.actorId, userId)),
      );
    expect(audit).toBeDefined();
    expect(audit!.details).toEqual({ pending: [] });
  });

  it('si un almacén falla, la cuenta se borra igual y lo pendiente queda en la cola', async () => {
    const { cookie, userId } = await signUp(app, `${PREFIX}-fallo@lexia.local`);
    stores.deleteUploads.mockRejectedValue(new Error('MinIO caído'));

    const res = await app.inject({
      method: 'DELETE',
      url: '/api/me/account',
      headers: { cookie },
    });

    expect(res.statusCode).toBe(204);
    expect(await db.select().from(schema.users).where(eq(schema.users.id, userId))).toHaveLength(0);
    // Los demás almacenes se borran aunque MinIO haya fallado.
    expect(stores.deleteVectors).toHaveBeenCalledWith(userId);
    expect(stores.deleteTraces).toHaveBeenCalledWith(userId);

    const pending = await db
      .select()
      .from(schema.pendingErasures)
      .where(eq(schema.pendingErasures.userId, userId));
    expect(pending).toHaveLength(1);
    expect(pending[0]!.store).toBe('uploads');
    expect(pending[0]!.attempts).toBe(1);
    expect(pending[0]!.lastError).toContain('MinIO caído');

    const [audit] = await db
      .select()
      .from(schema.auditLog)
      .where(
        and(eq(schema.auditLog.action, 'account.deleted'), eq(schema.auditLog.actorId, userId)),
      );
    expect(audit!.details).toEqual({ pending: ['uploads'] });

    await db.delete(schema.pendingErasures).where(eq(schema.pendingErasures.userId, userId));
  });

  it('si PostgreSQL falla, no toca ningún almacén externo', async () => {
    const brokenDb = {
      delete: () => {
        throw new Error('PostgreSQL caído');
      },
    } as unknown as typeof db;

    await expect(eraseAccount(brokenDb, 'cualquier-id', stores)).rejects.toThrow(
      'PostgreSQL caído',
    );
    expect(stores.deleteUploads).not.toHaveBeenCalled();
    expect(stores.deleteVectors).not.toHaveBeenCalled();
    expect(stores.deleteTraces).not.toHaveBeenCalled();
  });
});
