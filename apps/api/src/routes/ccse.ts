import type { FastifyPluginAsync } from 'fastify';
import { requireAuth } from '../middleware/requireAuth.js';
import {
  countCcseMistakes,
  evaluateCcseAnswers,
  generateCcsePractice,
  generateCcseQuiz,
  getCcseAttemptDetail,
  listCcseAttempts,
} from '@lexia/core';

const UUID_RE = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export const ccseRoute: FastifyPluginAsync = async (app) => {
  app.post('/api/ccse/quiz', { preHandler: [requireAuth] }, async (request, reply) => {
    const body = request.body as { size?: number } | null;
    const quizSize = Math.min(Math.max(body?.size ?? 25, 5), 50);
    const result = await generateCcseQuiz(request.userId, quizSize);
    if (!result.attemptId) {
      return reply
        .status(503)
        .send({ error: 'SERVICE_UNAVAILABLE', message: 'No se pudo generar el simulacro' });
    }
    return result;
  });

  app.post(
    '/api/ccse/attempts/:attemptId/submit',
    { preHandler: [requireAuth] },
    async (request, reply) => {
      const { attemptId } = request.params as { attemptId: string };
      const body = request.body as {
        answers?: Array<{ questionId: string; selectedOption: number }>;
      } | null;
      const answers = body?.answers;

      if (!Array.isArray(answers) || answers.length === 0) {
        return reply.status(400).send({ error: 'BAD_REQUEST', message: 'answers es requerido' });
      }

      const outcome = await evaluateCcseAnswers(request.userId, attemptId, answers);
      if (outcome.ok) return outcome.result;

      switch (outcome.error) {
        case 'NOT_FOUND':
          return reply.status(404).send({ error: 'NOT_FOUND' });
        case 'ALREADY_COMPLETED':
          return reply
            .status(409)
            .send({ error: 'ALREADY_COMPLETED', message: 'El simulacro ya fue corregido' });
        case 'INVALID_ANSWERS':
          return reply.status(400).send({
            error: 'BAD_REQUEST',
            message: 'Las respuestas deben ser preguntas del simulacro, sin repetir',
          });
      }
    },
  );

  app.get('/api/ccse/history', { preHandler: [requireAuth] }, async (request) => ({
    attempts: await listCcseAttempts(request.userId),
  }));

  app.get(
    '/api/ccse/attempts/:attemptId',
    { preHandler: [requireAuth] },
    async (request, reply) => {
      const { attemptId } = request.params as { attemptId: string };
      const detail = UUID_RE.test(attemptId)
        ? await getCcseAttemptDetail(request.userId, attemptId)
        : null;
      return detail ?? reply.status(404).send({ error: 'NOT_FOUND' });
    },
  );

  app.get('/api/ccse/mistakes', { preHandler: [requireAuth] }, async (request) => ({
    count: await countCcseMistakes(request.userId),
  }));

  app.post('/api/ccse/practice', { preHandler: [requireAuth] }, async (request, reply) => {
    const practice = await generateCcsePractice(request.userId);
    return (
      practice ??
      reply
        .status(409)
        .send({ error: 'NO_MISTAKES', message: 'No hay preguntas falladas para practicar' })
    );
  });
};
