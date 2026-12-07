import type { FastifyPluginAsync } from 'fastify';
import { requireAdmin } from '../middleware/requireAdmin.js';
import { createDb, schema } from '@lexia/db';
import { and, asc, eq } from 'drizzle-orm';

const db = createDb(process.env.DATABASE_URL ?? '');

// Solicitudes de revisión humana (SPEC 04). Estados: pending → in_review → resolved.
const REVIEW_STATUSES = ['pending', 'in_review', 'resolved'] as const;
type ReviewStatus = (typeof REVIEW_STATUSES)[number];
const ALLOWED_TRANSITIONS: Record<ReviewStatus, ReviewStatus[]> = {
  pending: ['in_review', 'resolved'],
  in_review: ['resolved'],
  resolved: [],
};
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isReviewStatus(value: unknown): value is ReviewStatus {
  return typeof value === 'string' && (REVIEW_STATUSES as readonly string[]).includes(value);
}

/** Leer la conversación de un usuario es un acceso a datos personales: cada acceso queda trazado. */
async function logAdminAccess(
  adminId: string,
  action: 'review_request_viewed' | 'review_request_updated',
  requestId: string,
  details: Record<string, unknown>,
): Promise<void> {
  await db.insert(schema.auditLog).values({
    actorType: 'user',
    actorId: adminId,
    surface: 'web',
    action,
    targetType: 'human_review_request',
    targetId: requestId,
    details,
  });
}

export const adminRoute: FastifyPluginAsync = async (app) => {
  app.get('/api/admin/review-requests', { preHandler: [requireAdmin] }, async (request, reply) => {
    const { status = 'pending' } = request.query as { status?: string };
    if (!isReviewStatus(status)) {
      return reply.status(400).send({
        error: 'BAD_REQUEST',
        message: `status debe ser uno de: ${REVIEW_STATUSES.join(', ')}`,
      });
    }

    const requests = await db
      .select()
      .from(schema.humanReviewRequests)
      .where(eq(schema.humanReviewRequests.status, status))
      .orderBy(asc(schema.humanReviewRequests.createdAt));
    return { requests, total: requests.length };
  });

  app.get(
    '/api/admin/review-requests/:id',
    { preHandler: [requireAdmin] },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      if (!UUID_RE.test(id)) return reply.status(404).send({ error: 'NOT_FOUND' });

      const [reviewRequest] = await db
        .select()
        .from(schema.humanReviewRequests)
        .where(eq(schema.humanReviewRequests.id, id));
      if (!reviewRequest) return reply.status(404).send({ error: 'NOT_FOUND' });

      // Solo la conversación de esta solicitud: no hay endpoint que liste las de un usuario.
      const messages = reviewRequest.conversationId
        ? await db
            .select({
              role: schema.messages.role,
              content: schema.messages.content,
              createdAt: schema.messages.createdAt,
            })
            .from(schema.messages)
            .where(eq(schema.messages.conversationId, reviewRequest.conversationId))
            .orderBy(asc(schema.messages.createdAt))
        : [];

      await logAdminAccess(request.userId, 'review_request_viewed', id, {
        conversationId: reviewRequest.conversationId,
        messagesCount: messages.length,
      });

      return { request: reviewRequest, messages };
    },
  );

  app.patch(
    '/api/admin/review-requests/:id',
    { preHandler: [requireAdmin] },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const body = request.body as { status?: unknown } | null;
      const next = body?.status;
      if (next !== 'in_review' && next !== 'resolved') {
        return reply
          .status(400)
          .send({ error: 'BAD_REQUEST', message: 'status debe ser in_review o resolved' });
      }
      if (!UUID_RE.test(id)) return reply.status(404).send({ error: 'NOT_FOUND' });

      const [current] = await db
        .select({ status: schema.humanReviewRequests.status })
        .from(schema.humanReviewRequests)
        .where(eq(schema.humanReviewRequests.id, id));
      if (!current) return reply.status(404).send({ error: 'NOT_FOUND' });

      const from = current.status as ReviewStatus;
      if (!ALLOWED_TRANSITIONS[from]?.includes(next)) {
        return reply.status(409).send({
          error: 'CONFLICT',
          message: `No se puede pasar de ${from} a ${next}`,
        });
      }

      const [updated] = await db
        .update(schema.humanReviewRequests)
        .set({ status: next, ...(next === 'resolved' && { reviewedAt: new Date() }) })
        // Solo si nadie la cambió entre la lectura y la escritura.
        .where(
          and(eq(schema.humanReviewRequests.id, id), eq(schema.humanReviewRequests.status, from)),
        )
        .returning();
      if (!updated) {
        return reply
          .status(409)
          .send({ error: 'CONFLICT', message: 'La solicitud cambió de estado; vuelve a cargarla' });
      }

      await logAdminAccess(request.userId, 'review_request_updated', id, { from, to: next });

      return updated;
    },
  );

  app.get('/api/admin/ccse/questions', { preHandler: [requireAdmin] }, async (request) => {
    const query = request.query as { verified?: string };

    if (query.verified === 'true') {
      const questions = await db
        .select()
        .from(schema.ccseQuestions)
        .where(eq(schema.ccseQuestions.verifiedByHuman, true));
      return { questions, total: questions.length };
    }

    if (query.verified === 'false') {
      const questions = await db
        .select()
        .from(schema.ccseQuestions)
        .where(eq(schema.ccseQuestions.verifiedByHuman, false));
      return { questions, total: questions.length };
    }

    const questions = await db.select().from(schema.ccseQuestions);
    return { questions, total: questions.length };
  });

  app.patch(
    '/api/admin/ccse/questions/:id',
    { preHandler: [requireAdmin] },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const body = request.body as { verifiedByHuman?: boolean } | null;

      if (typeof body?.verifiedByHuman !== 'boolean') {
        return reply
          .status(400)
          .send({ error: 'BAD_REQUEST', message: 'verifiedByHuman boolean requerido' });
      }

      const updated = await db
        .update(schema.ccseQuestions)
        .set({ verifiedByHuman: body.verifiedByHuman })
        .where(eq(schema.ccseQuestions.id, id))
        .returning({ id: schema.ccseQuestions.id });

      if (!updated.length) return reply.status(404).send({ error: 'NOT_FOUND' });
      return { id, verifiedByHuman: body.verifiedByHuman };
    },
  );
};
