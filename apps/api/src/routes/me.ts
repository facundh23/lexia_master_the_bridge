import type { FastifyPluginAsync } from 'fastify';
import { requireAuth } from '../middleware/requireAuth.js';
import { createDb, schema } from '@lexia/db';
import { eq, and, inArray, asc } from 'drizzle-orm';
import { decryptCase } from './cases.js';
import { eraseAccount } from '../privacy/erasure.js';
import { getExternalStores } from '../privacy/stores.js';

const db = createDb(process.env.DATABASE_URL ?? '');

export const meRoute: FastifyPluginAsync = async (app) => {
  app.get('/api/me', { preHandler: [requireAuth] }, async (request, reply) => {
    const user = await db
      .select({
        id: schema.users.id,
        email: schema.users.email,
        name: schema.users.name,
        emailVerified: schema.users.emailVerified,
        createdAt: schema.users.createdAt,
      })
      .from(schema.users)
      .where(eq(schema.users.id, request.userId))
      .then((rows) => rows[0]);

    if (!user) return reply.status(404).send({ error: 'NOT_FOUND' });
    return user;
  });

  app.get('/api/me/export', { preHandler: [requireAuth] }, async (request) => {
    const [user] = await db.select().from(schema.users).where(eq(schema.users.id, request.userId));

    const userCases = await db
      .select()
      .from(schema.cases)
      .where(eq(schema.cases.userId, request.userId));

    const userConversations = await db
      .select()
      .from(schema.conversations)
      .where(eq(schema.conversations.userId, request.userId));

    // Portabilidad (art. 20 RGPD): los mensajes de cada conversación y el expediente descifrado.
    const conversationIds = userConversations.map((c) => c.id);
    const userMessages = conversationIds.length
      ? await db
          .select()
          .from(schema.messages)
          .where(inArray(schema.messages.conversationId, conversationIds))
          .orderBy(asc(schema.messages.createdAt))
      : [];

    return {
      user,
      cases: userCases.map(decryptCase),
      conversations: userConversations.map((c) => ({
        ...c,
        messages: userMessages.filter((m) => m.conversationId === c.id),
      })),
      exportedAt: new Date(),
    };
  });

  // Art. 17 RGPD: borra la cuenta en PostgreSQL y sus datos en MinIO, Chroma y Langfuse (SPEC 07).
  app.delete('/api/me/account', { preHandler: [requireAuth] }, async (request, reply) => {
    await eraseAccount(db, request.userId, getExternalStores());
    return reply.status(204).send();
  });

  app.get('/api/me/usage', { preHandler: [requireAuth] }, async (request) => {
    const now = new Date();
    const period = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;

    const rows = await db
      .select({
        tokensUsed: schema.tokenUsage.tokensUsed,
        periodMonth: schema.tokenUsage.periodMonth,
      })
      .from(schema.tokenUsage)
      .where(
        and(
          eq(schema.tokenUsage.userId, request.userId),
          eq(schema.tokenUsage.periodMonth, period),
        ),
      );

    const tokensUsed = rows[0]?.tokensUsed ?? 0;
    return {
      period,
      tokensUsed,
      limit: 50_000,
      remaining: Math.max(0, 50_000 - tokensUsed),
      percentUsed: Math.round((tokensUsed / 50_000) * 100),
    };
  });

  app.post('/api/me/request-review', { preHandler: [requireAuth] }, async (request, reply) => {
    const body = request.body as { reason?: string; conversationId?: string } | null;

    if (!body?.reason || body.reason.trim().length === 0) {
      return reply.status(400).send({ error: 'BAD_REQUEST', message: 'reason es requerido' });
    }

    const { requestHumanReview } = await import('@lexia/core');
    const result = await requestHumanReview({
      userId: request.userId,
      reason: body.reason.trim(),
      conversationId: body.conversationId,
    });

    return reply.status(201).send(result);
  });
};
