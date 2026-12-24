import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { smtpOptions } from '../src/mailer.js';

describe('smtpOptions (SPEC 17)', () => {
  it('usa el servidor local sin credenciales por defecto', () => {
    const options = smtpOptions({});
    expect(options).toMatchObject({ host: 'localhost', port: 1025, secure: false });
    expect(options.auth).toBeUndefined();
  });

  it('envía las credenciales y usa TLS directo en el puerto 465', () => {
    const options = smtpOptions({
      SMTP_HOST: 'smtp.resend.com',
      SMTP_PORT: '465',
      SMTP_USER: 'u',
      SMTP_PASS: 'p',
    });
    expect(options).toMatchObject({
      host: 'smtp.resend.com',
      port: 465,
      secure: true,
      auth: { user: 'u', pass: 'p' },
    });
  });

  it('con credenciales exige TLS y un certificado válido', () => {
    const options = smtpOptions({ SMTP_PORT: '587', SMTP_USER: 'u', SMTP_PASS: 'p' });
    expect(options).toMatchObject({ secure: false, requireTLS: true });
    expect(options.tls?.rejectUnauthorized).not.toBe(false);
  });

  it('falla si solo hay usuario o solo contraseña', () => {
    expect(() => smtpOptions({ SMTP_USER: 'u' })).toThrow(/SMTP_PASS/);
    expect(() => smtpOptions({ SMTP_PASS: 'p' })).toThrow(/SMTP_USER/);
  });
});

describe('docker-compose.prod.yml — correo (SPEC 17)', () => {
  const compose = readFileSync(resolve(__dirname, '../../../docker-compose.prod.yml'), 'utf-8');

  it.each(['SMTP_HOST', 'SMTP_PORT', 'SMTP_USER', 'SMTP_PASS', 'SMTP_FROM', 'BETTER_AUTH_URL'])(
    'pasa %s',
    (name) => {
      expect(compose).toMatch(new RegExp(`^ {6}${name}: \\S`, 'm'));
    },
  );
});
