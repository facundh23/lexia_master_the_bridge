import type { FastifyReply, FastifyRequest } from 'fastify';
import { pwnedPassword } from 'hibp';

export async function hibpPasswordCheck(
  request: FastifyRequest,
  reply: FastifyReply,
): Promise<void> {
  // `password` en el registro, `newPassword` al recuperar la cuenta (SPEC 19).
  const body = request.body as { password?: string; newPassword?: string } | undefined;
  const password = body?.newPassword ?? body?.password;
  if (!password) return;

  // Skip HIBP in test environment to avoid network calls
  if (process.env.NODE_ENV === 'test') return;

  const count = await pwnedPassword(password);
  if (count > 0) {
    return reply.status(400).send({
      error: 'HIBP_PWNED',
      message:
        'Esta contraseña fue expuesta en filtraciones de datos públicas. Elegí una diferente.',
    });
  }
}
