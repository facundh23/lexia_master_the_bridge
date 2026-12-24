import nodemailer from 'nodemailer';
import type SMTPTransport from 'nodemailer/lib/smtp-transport/index.js';

/**
 * Con credenciales (producción) se exige TLS y un certificado válido. Sin ellas (Mailhog en
 * desarrollo) se acepta la conexión sin cifrar.
 */
export function smtpOptions(env: NodeJS.ProcessEnv = process.env): SMTPTransport.Options {
  const user = env.SMTP_USER;
  const pass = env.SMTP_PASS;
  if (Boolean(user) !== Boolean(pass)) {
    throw new Error(`Falta ${user ? 'SMTP_PASS' : 'SMTP_USER'}: el correo necesita las dos`);
  }

  const port = Number(env.SMTP_PORT ?? '1025');
  const secure = port === 465;
  const base = { host: env.SMTP_HOST ?? 'localhost', port, secure };

  return user && pass
    ? { ...base, requireTLS: !secure, auth: { user, pass } }
    : { ...base, tls: { rejectUnauthorized: false } };
}

export const mailer = nodemailer.createTransport(smtpOptions());
