import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { eq } from 'drizzle-orm';
import { createDb, schema } from '@lexia/db';

const { sendMail, pwnedPassword } = vi.hoisted(() => ({
  sendMail: vi.fn(async (_mail: { to: string; html: string }) => {}),
  pwnedPassword: vi.fn(async (_password: string) => 0),
}));
vi.mock('../src/mailer.js', () => ({ mailer: { sendMail } }));
vi.mock('hibp', () => ({ pwnedPassword }));

// Better Auth desactiva el control de origen si detecta un entorno de test al crearse: se carga
// como en desarrollo para probar el control real, y después se restaura.
vi.stubEnv('NODE_ENV', 'development');
vi.stubEnv('TEST', '');
const { buildServer } = await import('../src/server.js');
const { auth } = await import('../src/auth.js');
await auth.$context;
vi.unstubAllEnvs();

const REDIRECT = 'http://localhost:3000/restablecer';
const OLD_PASSWORD = 'ContraseñaVieja123!';
const NEW_PASSWORD = 'ContraseñaNueva456!';

describe('Recuperar la contraseña (SPEC 19)', () => {
  let app: FastifyInstance;
  let cookie: string;
  const db = createDb(process.env.DATABASE_URL ?? '');
  const email = `reset-${Date.now()}@lexia.local`;

  const post = (url: string, payload: object) =>
    app.inject({
      method: 'POST',
      url,
      headers: { origin: 'http://localhost:3000' },
      payload,
    });
  const requestReset = (address: string, redirectTo = REDIRECT) =>
    post('/api/auth/request-password-reset', { email: address, redirectTo });
  const reset = (token: string, newPassword: string) =>
    post('/api/auth/reset-password', { token, newPassword });
  const signIn = (password: string) => post('/api/auth/sign-in/email', { email, password });

  async function newToken(): Promise<string> {
    expect((await requestReset(email)).statusCode).toBe(200);
    const html = sendMail.mock.calls.at(-1)![0].html;
    return /reset-password\/([^?]+)\?/.exec(html)![1]!;
  }

  beforeAll(async () => {
    app = await buildServer();
    await app.ready();
    await post('/api/auth/sign-up/email', {
      email,
      password: OLD_PASSWORD,
      name: 'Reset <b>Test</b>',
      acceptedLegal: true,
    });
    await db.update(schema.users).set({ emailVerified: true }).where(eq(schema.users.email, email));
    const res = await signIn(OLD_PASSWORD);
    cookie = String(res.headers['set-cookie']).split(';')[0]!;
  });

  beforeEach(() => {
    sendMail.mockClear();
    pwnedPassword.mockResolvedValue(0);
  });

  afterAll(async () => {
    await db.delete(schema.users).where(eq(schema.users.email, email));
    await app.close();
  });

  it('responde igual si la cuenta no existe, y no envía nada', async () => {
    const unknown = await requestReset('no-existe@lexia.local');
    expect(sendMail).not.toHaveBeenCalled();
    const known = await requestReset(email);
    expect(unknown.statusCode).toBe(known.statusCode);
    expect(unknown.json()).toEqual(known.json());
  });

  it('escapa el nombre en el correo', async () => {
    await newToken();
    expect(sendMail.mock.calls[0]![0].html).not.toContain('<b>Test</b>');
  });

  it('rechaza un destino que no es de la web', async () => {
    const res = await requestReset(email, 'https://otro-sitio.example/robar');
    expect(res.statusCode).toBe(403);
    expect(sendMail).not.toHaveBeenCalled();
  });

  it('rechaza una contraseña filtrada', async () => {
    const token = await newToken();
    vi.stubEnv('NODE_ENV', 'development');
    pwnedPassword.mockResolvedValue(5);
    const res = await reset(token, NEW_PASSWORD);
    vi.unstubAllEnvs();
    expect(res.statusCode).toBe(400);
    expect(res.json().error).toBe('HIBP_PWNED');
  });

  it('cambia la contraseña, cierra las sesiones y el enlace sirve una sola vez', async () => {
    const me = () => app.inject({ method: 'GET', url: '/api/me', headers: { cookie } });
    expect((await me()).statusCode).toBe(200);

    const token = await newToken();
    expect((await reset(token, NEW_PASSWORD)).statusCode).toBe(200);

    expect((await me()).statusCode).toBe(401);
    expect((await signIn(OLD_PASSWORD)).statusCode).toBe(401);
    expect((await signIn(NEW_PASSWORD)).statusCode).toBe(200);
    expect((await reset(token, 'OtraContraseña789!')).statusCode).toBe(400);
  });

  it('limita las solicitudes de recuperación', async () => {
    let status = 200;
    for (let i = 0; i < 12 && status !== 429; i++) {
      status = (await requestReset('no-existe@lexia.local')).statusCode;
    }
    expect(status).toBe(429);
  });
});
