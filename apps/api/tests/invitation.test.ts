import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { like } from 'drizzle-orm';
import { createDb, schema } from '@lexia/db';
import { isInvited } from '../src/invitation.js';
import { buildServer } from '../src/server.js';

describe('isInvited (SPEC 23)', () => {
  it('sin lista, el registro está abierto', () => {
    expect(isInvited('ana@example.com', {})).toBe(true);
    expect(isInvited('ana@example.com', { ALLOWED_EMAILS: ' , ' })).toBe(true);
  });

  it('con lista, solo entran sus emails, sin distinguir mayúsculas ni espacios', () => {
    const env = { ALLOWED_EMAILS: 'Ana@Example.com , luis@example.com' };
    expect(isInvited('ana@example.com', env)).toBe(true);
    expect(isInvited('LUIS@example.com', env)).toBe(true);
    expect(isInvited('otra@example.com', env)).toBe(false);
    expect(isInvited('ana@example.com.ar', env)).toBe(false);
  });

  it('los administradores siempre pueden registrarse', () => {
    const env = { ALLOWED_EMAILS: 'ana@example.com', ADMIN_EMAILS: 'admin@example.com' };
    expect(isInvited('admin@example.com', env)).toBe(true);
  });
});

describe('Registro por invitación (SPEC 23)', () => {
  let app: FastifyInstance;
  const db = createDb(process.env.DATABASE_URL ?? '');
  const domain = `invitacion-${Date.now()}.local`;
  const password = 'TestPassword123!';

  const post = (url: string, payload: object) => app.inject({ method: 'POST', url, payload });
  const signUp = (name: string, url = '/api/auth/sign-up/email') =>
    post(url, { email: `${name}@${domain}`, password, name, acceptedLegal: true });
  const accounts = async () =>
    (
      await db
        .select({ email: schema.users.email })
        .from(schema.users)
        .where(like(schema.users.email, `%@${domain}`))
    ).map((u) => u.email.split('@')[0]);

  beforeAll(async () => {
    app = await buildServer();
    await app.ready();
  });

  afterEach(async () => {
    vi.unstubAllEnvs();
    await db.delete(schema.users).where(like(schema.users.email, `%@${domain}`));
  });

  afterAll(async () => {
    await app.close();
  });

  it('crea la cuenta de un email invitado', async () => {
    vi.stubEnv('ALLOWED_EMAILS', `ana@${domain}`);
    expect((await signUp('ana')).statusCode).toBe(200);
    expect(await accounts()).toEqual(['ana']);
  });

  it('rechaza a los demás con un mensaje claro y no crea la cuenta', async () => {
    vi.stubEnv('ALLOWED_EMAILS', `ana@${domain}`);
    const res = await signUp('otra');
    expect(res.statusCode).toBe(403);
    expect(res.json()).toMatchObject({ code: 'NOT_INVITED' });
    expect(res.json().message).toMatch(/prueba cerrada/);
    expect(await accounts()).toEqual([]);
  });

  it('tampoco se puede crear la cuenta por otras formas de la misma ruta', async () => {
    vi.stubEnv('ALLOWED_EMAILS', `ana@${domain}`);
    await signUp('otra', '/api/auth/sign-up/email/');
    await signUp('otra', '/api/auth//sign-up/email');
    expect(await accounts()).toEqual([]);
  });

  it('quien ya tenía cuenta sigue entrando aunque no esté en la lista', async () => {
    await signUp('vieja');
    vi.stubEnv('ALLOWED_EMAILS', `ana@${domain}`);
    const res = await post('/api/auth/sign-in/email', { email: `vieja@${domain}`, password });
    expect(res.statusCode).toBe(200);
  });
});
