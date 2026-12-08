import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildServer } from '../src/server.js';
import { LEGAL_VERSION } from '../src/legal.js';
import { createDb, schema } from '@lexia/db';
import { eq, like } from 'drizzle-orm';

const DB_URL = process.env.DATABASE_URL ?? '';
const PREFIX = `legal-${Date.now()}`;

describe('Aceptación de términos y política en el registro (SPEC 06)', () => {
  let app: FastifyInstance;
  const db = createDb(DB_URL);

  beforeAll(async () => {
    app = await buildServer();
    await app.ready();
  });

  afterAll(async () => {
    await db.delete(schema.users).where(like(schema.users.email, `${PREFIX}%`));
    await app.close();
  });

  function signUp(email: string, extra: Record<string, unknown>) {
    return app.inject({
      method: 'POST',
      url: '/api/auth/sign-up/email',
      payload: { email, password: 'TestPassword123!', name: 'Legal Test', ...extra },
    });
  }

  async function findUser(email: string) {
    const [user] = await db.select().from(schema.users).where(eq(schema.users.email, email));
    return user;
  }

  it.each([
    ['sin el campo', {}],
    ['con false', { acceptedLegal: false }],
    ['con un texto', { acceptedLegal: 'true' }],
  ])('rechaza el registro %s (400) y no crea la cuenta', async (_name, extra) => {
    const email = `${PREFIX}-${Math.random().toString(36).slice(2)}@lexia.local`;
    const res = await signUp(email, extra);
    expect(res.statusCode).toBe(400);
    expect(res.json().error).toBe('LEGAL_ACCEPTANCE_REQUIRED');
    expect(await findUser(email)).toBeUndefined();
  });

  it('con la aceptación crea la cuenta y guarda la fecha y la versión', async () => {
    const email = `${PREFIX}-ok@lexia.local`;
    const before = Date.now();
    const res = await signUp(email, { acceptedLegal: true });
    expect(res.statusCode).toBe(200);
    const user = await findUser(email);
    expect(user!.legalVersion).toBe(LEGAL_VERSION);
    expect(user!.legalAcceptedAt!.getTime()).toBeGreaterThanOrEqual(before - 1000);
  });

  it.each([
    ['la versión', { legalVersion: '0.0' }],
    ['la fecha', { legalAcceptedAt: '2000-01-01T00:00:00.000Z' }],
  ])('el cliente no puede fijar %s: Better Auth rechaza el registro', async (_name, forged) => {
    const email = `${PREFIX}-forjado-${Math.random().toString(36).slice(2)}@lexia.local`;
    const res = await signUp(email, { acceptedLegal: true, ...forged });
    expect(res.statusCode).toBe(400);
    expect(res.json().code).toBe('FIELD_NOT_ALLOWED');
    expect(await findUser(email)).toBeUndefined();
  });

  it('la versión coincide con la cabecera de la política y de los términos', async () => {
    const { readFile } = await import('node:fs/promises');
    for (const file of ['privacy_policy.md', 'terms_of_service.md']) {
      const text = await readFile(new URL(`../../../docs/legal/${file}`, import.meta.url), 'utf-8');
      expect(text).toContain(`**Versión:** ${LEGAL_VERSION}`);
    }
  });

  it('GET /api/me/export incluye la aceptación y los mensajes de cada conversación', async () => {
    const email = `${PREFIX}-export@lexia.local`;
    const res = await signUp(email, { acceptedLegal: true });
    const setCookie = res.headers['set-cookie'];
    const cookie = Array.isArray(setCookie) ? setCookie[0]! : (setCookie ?? '');
    await app.inject({
      method: 'POST',
      url: '/api/conversations',
      headers: { cookie },
      payload: { title: 'Export' },
    });
    await app.inject({
      method: 'POST',
      url: '/api/cases',
      headers: { cookie },
      payload: { countryOrigin: 'Colombia', arrivalDate: '2023-01-01' },
    });

    const exp = await app.inject({ method: 'GET', url: '/api/me/export', headers: { cookie } });
    const body = exp.json();
    expect(body.user.legalVersion).toBe(LEGAL_VERSION);
    expect(body.user.legalAcceptedAt).toBeTruthy();
    expect(body.conversations[0].messages[0].content).toContain('Soy un sistema de IA');
    // El expediente se exporta descifrado: un texto cifrado no sirve al usuario.
    expect(body.cases[0].countryOrigin).toBe('Colombia');
  });
});
