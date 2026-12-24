import { afterEach, describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildServer } from '../src/server.js';

describe('IP del cliente detrás de Caddy (SPEC 18)', () => {
  let app: FastifyInstance;

  async function start(nodeEnv: string) {
    vi.stubEnv('NODE_ENV', nodeEnv);
    vi.stubEnv('PII_ENCRYPTION_KEY', 'test-key');
    vi.stubEnv('ADMIN_EMAILS', 'admin@lexia.local');
    app = await buildServer();
    app.get('/test/ip', async (request) => ({ ip: request.ip }));
    await app.ready();
  }

  const ipFor = async (forwarded: string) =>
    (
      await app.inject({
        method: 'GET',
        url: '/test/ip',
        headers: { 'x-forwarded-for': forwarded },
      })
    ).json().ip;

  const signIn = (ip: string) =>
    app.inject({
      method: 'POST',
      url: '/api/auth/sign-in/email',
      headers: { 'x-forwarded-for': ip },
      payload: { email: 'nadie@lexia.local', password: 'ContraseñaIncorrecta1!' },
    });

  afterEach(async () => {
    await app.close();
    vi.unstubAllEnvs();
  });

  it('en producción, cada cliente tiene su propio límite de inicio de sesión', async () => {
    await start('production');
    for (let i = 0; i < 5; i++) expect((await signIn('203.0.113.1')).statusCode).not.toBe(429);
    expect((await signIn('203.0.113.1')).statusCode).toBe(429);
    expect((await signIn('203.0.113.2')).statusCode).not.toBe(429);
  });

  it('en producción, solo cuenta la IP que añade Caddy, no la que escriba el cliente', async () => {
    await start('production');
    expect(await ipFor('1.2.3.4, 203.0.113.1')).toBe('203.0.113.1');
  });

  it('fuera de producción ignora la cabecera', async () => {
    await start('test');
    expect(await ipFor('203.0.113.1')).toBe('127.0.0.1');
  });
});
