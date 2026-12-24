import { betterAuth } from 'better-auth';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { createDb, schema } from '@lexia/db';
import { mailer } from './mailer.js';
import { LEGAL_VERSION } from './legal.js';

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) throw new Error('DATABASE_URL is required');

const secret = process.env.BETTER_AUTH_SECRET;
if (!secret) throw new Error('BETTER_AUTH_SECRET is required');

const db = createDb(databaseUrl);

/** El nombre lo escribe la persona al registrarse: no puede llegar como HTML al correo. */
function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

const requireEmailVerification = process.env.NODE_ENV !== 'test';

export const auth = betterAuth({
  database: drizzleAdapter(db, {
    provider: 'pg',
    schema: {
      users: schema.users,
      sessions: schema.sessions,
      accounts: schema.accounts,
      verifications: schema.verifications,
    },
    usePlural: true,
  }),
  secret,
  baseURL: process.env.BETTER_AUTH_URL ?? 'http://localhost:4000',
  emailAndPassword: {
    enabled: true,
    minPasswordLength: 12,
    requireEmailVerification,
    // SPEC 19: el enlace vale una hora y una sola vez, y el cambio cierra las sesiones abiertas.
    resetPasswordTokenExpiresIn: 60 * 60,
    revokeSessionsOnPasswordReset: true,
    sendResetPassword: async ({ user, url }) => {
      await mailer.sendMail({
        from: process.env.SMTP_FROM ?? 'noreply@lexia.local',
        to: user.email,
        subject: 'Cambiá tu contraseña de Lexia',
        html: `<p>Hola ${escapeHtml(user.name || user.email)},</p>
               <p>Para elegir una contraseña nueva hacé clic aquí:</p>
               <p><a href="${escapeHtml(url)}">Cambiar contraseña</a></p>
               <p>El enlace expira en una hora.</p>
               <p><small>Si no lo pediste, ignorá este mensaje: tu contraseña no cambia.</small></p>`,
      });
    },
  },
  emailVerification: {
    sendVerificationEmail: async ({ user, url }: any) => {
      await mailer.sendMail({
        from: process.env.SMTP_FROM ?? 'noreply@lexia.local',
        to: user.email,
        subject: 'Verificá tu email en Lexia',
        html: `<p>Hola ${user.name ?? user.email},</p>
               <p>Para verificar tu cuenta hacé clic aquí:</p>
               <p><a href="${url}">Verificar email</a></p>
               <p>El enlace expira en 24 horas.</p>
               <p><small>Si no creaste una cuenta en Lexia, ignorá este mensaje.</small></p>`,
      });
    },
    autoSignInAfterVerification: true,
  },
  user: {
    additionalFields: {
      // input: false — el cliente no puede escribirlos; los sella el hook de abajo.
      legalAcceptedAt: { type: 'date', required: false, input: false },
      legalVersion: { type: 'string', required: false, input: false },
    },
  },
  databaseHooks: {
    user: {
      create: {
        // El único alta es sign-up/email, y requireLegalAcceptance ya exigió la aceptación.
        before: async (user) => ({
          data: { ...user, legalAcceptedAt: new Date(), legalVersion: LEGAL_VERSION },
        }),
      },
    },
  },
  trustedOrigins: [
    'http://localhost:3000',
    'http://localhost:4000',
    ...(process.env.TRUSTED_ORIGINS?.split(',') ?? []),
  ],
});
