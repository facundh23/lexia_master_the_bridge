import { APIError } from 'better-auth/api';

const parseEmails = (list: string | undefined): string[] =>
  (list ?? '')
    .split(',')
    .map((email) => email.trim().toLowerCase())
    .filter(Boolean);

/**
 * Prueba cerrada (SPEC 23): con `ALLOWED_EMAILS`, solo esos emails y los de los administradores
 * pueden crear cuenta. Vacía, el registro está abierto.
 */
export function isInvited(email: string, env: NodeJS.ProcessEnv = process.env): boolean {
  const allowed = parseEmails(env.ALLOWED_EMAILS);
  if (allowed.length === 0) return true;
  return [...allowed, ...parseEmails(env.ADMIN_EMAILS)].includes(email.trim().toLowerCase());
}

export function assertInvited(email: string): void {
  if (isInvited(email)) return;
  throw new APIError('FORBIDDEN', {
    code: 'NOT_INVITED',
    message:
      'Lexia está en prueba cerrada y este email no está en la lista de invitados. Si te invitaron, registrate con el email que diste.',
  });
}
