import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildServer } from '../src/server.js';
import { createDb, schema } from '@lexia/db';
import { and, eq, inArray } from 'drizzle-orm';

// Endpoints de admin para las solicitudes de revisión humana (SPEC 04, paso 6).
const db = createDb(process.env.DATABASE_URL ?? '');
const stamp = Date.now();
const adminEmail = `admin-review-${stamp}@lexia.local`;
const userEmail = `user-review-${stamp}@lexia.local`;

async function signUp(
  app: FastifyInstance,
  email: string,
): Promise<{ cookie: string; id: string }> {
  const res = await app.inject({
    method: 'POST',
    url: '/api/auth/sign-up/email',
    payload: { email, password: 'TestPassword123!', name: 'Review Test', acceptedLegal: true },
  });
  const setCookie = res.headers['set-cookie'];
  const cookie = Array.isArray(setCookie) ? setCookie[0]! : (setCookie ?? '');
  const [user] = await db
    .select({ id: schema.users.id })
    .from(schema.users)
    .where(eq(schema.users.email, email));
  return { cookie, id: user!.id };
}

describe('Admin — solicitudes de revisión humana', () => {
  let app: FastifyInstance;
  let admin: { cookie: string; id: string };
  let user: { cookie: string; id: string };
  let conversationId: string;
  let pendingId: string;
  let previousAdminEmails: string | undefined;

  async function newRequest(status = 'pending'): Promise<string> {
    const [row] = await db
      .insert(schema.humanReviewRequests)
      .values({ userId: user.id, conversationId, reason: `motivo ${status}`, status })
      .returning({ id: schema.humanReviewRequests.id });
    return row!.id;
  }

  function call(method: 'GET' | 'PATCH', url: string, cookie: string, payload?: unknown) {
    return app.inject({ method, url, headers: { cookie }, ...(payload ? { payload } : {}) });
  }

  beforeAll(async () => {
    previousAdminEmails = process.env.ADMIN_EMAILS;
    process.env.ADMIN_EMAILS = adminEmail;
    app = await buildServer();
    await app.ready();
    admin = await signUp(app, adminEmail);
    user = await signUp(app, userEmail);

    const [conv] = await db
      .insert(schema.conversations)
      .values({ userId: user.id, title: 'consulta' })
      .returning({ id: schema.conversations.id });
    conversationId = conv!.id;
    await db.insert(schema.messages).values([
      { conversationId, role: 'user', content: 'Soy de Ecuador y estoy en situación irregular' },
      { conversationId, role: 'assistant', content: 'La residencia irregular no computa.' },
    ]);
    pendingId = await newRequest('pending');
  });

  afterAll(async () => {
    await db.delete(schema.auditLog).where(eq(schema.auditLog.actorId, admin.id));
    await db.delete(schema.users).where(inArray(schema.users.email, [adminEmail, userEmail]));
    process.env.ADMIN_EMAILS = previousAdminEmails;
    await app.close();
  });

  it('sin sesión responde 401 y sin rol admin 403', async () => {
    const anon = await app.inject({ method: 'GET', url: '/api/admin/review-requests' });
    expect(anon.statusCode).toBe(401);

    for (const [method, url] of [
      ['GET', '/api/admin/review-requests'],
      ['GET', `/api/admin/review-requests/${pendingId}`],
      ['PATCH', `/api/admin/review-requests/${pendingId}`],
    ] as const) {
      const res = await call(method, url, user.cookie, { status: 'resolved' });
      expect(res.statusCode).toBe(403);
    }
  });

  it('lista por defecto las pendientes', async () => {
    const resolvedId = await newRequest('resolved');
    const res = await call('GET', '/api/admin/review-requests', admin.cookie);

    expect(res.statusCode).toBe(200);
    const ids = res.json().requests.map((r: { id: string }) => r.id);
    expect(ids).toContain(pendingId);
    expect(ids).not.toContain(resolvedId);
    const item = res.json().requests.find((r: { id: string }) => r.id === pendingId);
    expect(item).toMatchObject({ conversationId, userId: user.id, reason: 'motivo pending' });
  });

  it('?status= filtra y un estado desconocido devuelve 400', async () => {
    const reviewing = await newRequest('in_review');
    const res = await call('GET', '/api/admin/review-requests?status=in_review', admin.cookie);
    const ids = res.json().requests.map((r: { id: string }) => r.id);
    expect(ids).toContain(reviewing);
    expect(ids).not.toContain(pendingId);

    const bad = await call('GET', '/api/admin/review-requests?status=borrado', admin.cookie);
    expect(bad.statusCode).toBe(400);
  });

  it('el detalle devuelve la solicitud con los mensajes de su conversación, en orden', async () => {
    const res = await call('GET', `/api/admin/review-requests/${pendingId}`, admin.cookie);

    expect(res.statusCode).toBe(200);
    expect(res.json().request.id).toBe(pendingId);
    expect(res.json().messages.map((m: { role: string }) => m.role)).toEqual(['user', 'assistant']);
    expect(res.json().messages[0].content).toContain('Ecuador');
  });

  it('ver el detalle queda en el audit log', async () => {
    await call('GET', `/api/admin/review-requests/${pendingId}`, admin.cookie);
    const logs = await db
      .select()
      .from(schema.auditLog)
      .where(
        and(
          eq(schema.auditLog.actorId, admin.id),
          eq(schema.auditLog.action, 'review_request_viewed'),
          eq(schema.auditLog.targetId, pendingId),
        ),
      );
    expect(logs.length).toBeGreaterThan(0);
    expect(logs[0]!.actorType).toBe('user');
  });

  it('una solicitud inexistente o un id inválido devuelve 404', async () => {
    const missing = await call(
      'GET',
      '/api/admin/review-requests/00000000-0000-0000-0000-000000000000',
      admin.cookie,
    );
    expect(missing.statusCode).toBe(404);
    const invalid = await call('GET', '/api/admin/review-requests/no-es-uuid', admin.cookie);
    expect(invalid.statusCode).toBe(404);
  });

  it('pending → in_review → resolved, con reviewedAt al resolver y audit log', async () => {
    const id = await newRequest('pending');

    const toReview = await call('PATCH', `/api/admin/review-requests/${id}`, admin.cookie, {
      status: 'in_review',
    });
    expect(toReview.statusCode).toBe(200);
    expect(toReview.json()).toMatchObject({ id, status: 'in_review', reviewedAt: null });

    const toResolved = await call('PATCH', `/api/admin/review-requests/${id}`, admin.cookie, {
      status: 'resolved',
    });
    expect(toResolved.statusCode).toBe(200);
    expect(toResolved.json().status).toBe('resolved');
    expect(toResolved.json().reviewedAt).toBeTruthy();

    const logs = await db
      .select()
      .from(schema.auditLog)
      .where(
        and(
          eq(schema.auditLog.actorId, admin.id),
          eq(schema.auditLog.action, 'review_request_updated'),
          eq(schema.auditLog.targetId, id),
        ),
      );
    expect(logs.map((l) => (l.details as { to: string }).to).sort()).toEqual([
      'in_review',
      'resolved',
    ]);
  });

  it('un estado no permitido devuelve 400', async () => {
    for (const status of ['pending', 'borrado', undefined]) {
      const res = await call('PATCH', `/api/admin/review-requests/${pendingId}`, admin.cookie, {
        status,
      });
      expect(res.statusCode).toBe(400);
    }
  });

  it('una solicitud resuelta no se puede reabrir ni volver a revisión (409)', async () => {
    const id = await newRequest('resolved');
    const res = await call('PATCH', `/api/admin/review-requests/${id}`, admin.cookie, {
      status: 'in_review',
    });
    expect(res.statusCode).toBe(409);
  });
});
