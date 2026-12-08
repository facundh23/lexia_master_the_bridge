import type { FastifyReply, FastifyRequest } from 'fastify';

/**
 * El registro exige aceptar los términos y confirmar la lectura de la política de privacidad.
 * Se valida aquí y no solo en la web, para que no se pueda saltar llamando a la API.
 * La fecha y la versión las sella el servidor (databaseHooks en auth.ts), nunca el cliente.
 */
export async function requireLegalAcceptance(
  request: FastifyRequest<{ Body: { password?: string; acceptedLegal?: unknown } }>,
  reply: FastifyReply,
): Promise<void> {
  const accepted = request.body?.acceptedLegal;
  if (accepted !== true) {
    return reply.status(400).send({
      error: 'LEGAL_ACCEPTANCE_REQUIRED',
      message:
        'Para crear la cuenta tienes que aceptar los términos de uso y la política de privacidad.',
    });
  }
}
