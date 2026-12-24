import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildServer } from '../src/server.js';
import { CCSE_BANK_YEAR, createDb, schema } from '@lexia/db';
import { asc, eq, inArray } from 'drizzle-orm';

const DB_URL = process.env.DATABASE_URL ?? '';
const QUIZ_SIZE = 5;

describe('CCSE API — intentos', () => {
  let app: FastifyInstance;
  let cookie: string;
  let otherCookie: string;
  const stamp = Date.now();
  const email = `ccse-${stamp}@lexia.local`;
  const otherEmail = `ccse-other-${stamp}@lexia.local`;
  const db = createDb(DB_URL);
  let seededIds: string[] = [];

  async function signUp(address: string): Promise<string> {
    const res = await app.inject({
      method: 'POST',
      url: '/api/auth/sign-up/email',
      payload: {
        email: address,
        password: 'TestPassword123!',
        name: 'CCSE Test',
        acceptedLegal: true,
      },
    });
    const setCookie = res.headers['set-cookie'];
    return Array.isArray(setCookie) ? setCookie[0]! : (setCookie ?? '');
  }

  async function startQuiz(sessionCookie = cookie) {
    const res = await app.inject({
      method: 'POST',
      url: '/api/ccse/quiz',
      headers: { cookie: sessionCookie },
      payload: { size: QUIZ_SIZE },
    });
    expect(res.statusCode).toBe(200);
    return res.json() as { attemptId: string; questions: Array<{ id: string }> };
  }

  async function correctOptions(questionIds: string[]) {
    const rows = await db
      .select({ id: schema.ccseQuestions.id, correctOption: schema.ccseQuestions.correctOption })
      .from(schema.ccseQuestions)
      .where(inArray(schema.ccseQuestions.id, questionIds));
    return new Map(rows.map((r) => [r.id, r.correctOption]));
  }

  function submit(attemptId: string, answers: unknown, sessionCookie = cookie) {
    return app.inject({
      method: 'POST',
      url: `/api/ccse/attempts/${attemptId}/submit`,
      headers: { cookie: sessionCookie },
      payload: { answers },
    });
  }

  beforeAll(async () => {
    app = await buildServer();
    await app.ready();
    cookie = await signUp(email);
    otherCookie = await signUp(otherEmail);

    // Banco mínimo propio para no depender del seed de la base de tests.
    const inserted = await db
      .insert(schema.ccseQuestions)
      .values(
        Array.from({ length: QUIZ_SIZE }, (_, i) => ({
          questionText: `Pregunta de test ${stamp}-${i}`,
          options: ['A', 'B', 'C', 'D'],
          correctOption: i % 4,
          category: 'test',
          examTask: 1,
          verifiedByHuman: true,
          validYear: CCSE_BANK_YEAR,
          source: 'Test',
        })),
      )
      .returning({ id: schema.ccseQuestions.id });
    seededIds = inserted.map((r) => r.id);
  });

  afterAll(async () => {
    // Borrar usuarios elimina en cascada sus intentos y filas de intento.
    await db.delete(schema.users).where(inArray(schema.users.email, [email, otherEmail]));
    await db.delete(schema.ccseQuestions).where(inArray(schema.ccseQuestions.id, seededIds));
    await app.close();
  });

  it('generar un simulacro guarda sus preguntas en orden y sin responder', async () => {
    const quiz = await startQuiz();
    const rows = await db
      .select()
      .from(schema.ccseAttemptQuestions)
      .where(eq(schema.ccseAttemptQuestions.attemptId, quiz.attemptId))
      .orderBy(asc(schema.ccseAttemptQuestions.position));

    expect(rows.map((r) => r.position)).toEqual([0, 1, 2, 3, 4]);
    expect(rows.map((r) => r.questionId)).toEqual(quiz.questions.map((q) => q.id));
    expect(rows.every((r) => r.selectedOption === null && r.isCorrect === null)).toBe(true);
  });

  it('corregir actualiza las filas del intento sin duplicarlas', async () => {
    const quiz = await startQuiz();
    const ids = quiz.questions.map((q) => q.id);
    const correct = await correctOptions(ids);

    const res = await submit(
      quiz.attemptId,
      ids.map((id) => ({ questionId: id, selectedOption: correct.get(id)! })),
    );
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ score: QUIZ_SIZE, maxScore: QUIZ_SIZE, passed: true });

    const rows = await db
      .select()
      .from(schema.ccseAttemptQuestions)
      .where(eq(schema.ccseAttemptQuestions.attemptId, quiz.attemptId));
    expect(rows).toHaveLength(QUIZ_SIZE);
    expect(rows.every((r) => r.isCorrect === true)).toBe(true);
  });

  it('el puntaje se calcula sobre el tamaño del intento, no sobre las respuestas enviadas', async () => {
    const quiz = await startQuiz();
    const ids = quiz.questions.map((q) => q.id).slice(0, 2);
    const correct = await correctOptions(ids);

    const res = await submit(
      quiz.attemptId,
      ids.map((id) => ({ questionId: id, selectedOption: correct.get(id)! })),
    );
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ score: 2, maxScore: QUIZ_SIZE, passed: false });
  });

  it('rechaza con 400 la misma pregunta repetida (no se puede inflar el puntaje)', async () => {
    const quiz = await startQuiz();
    const first = quiz.questions[0]!.id;
    const correct = await correctOptions([first]);

    const res = await submit(
      quiz.attemptId,
      Array.from({ length: QUIZ_SIZE }, () => ({
        questionId: first,
        selectedOption: correct.get(first)!,
      })),
    );
    expect(res.statusCode).toBe(400);
  });

  it('rechaza con 400 una pregunta que no pertenece al intento', async () => {
    const quiz = await startQuiz();
    const res = await submit(quiz.attemptId, [
      { questionId: '00000000-0000-0000-0000-000000000000', selectedOption: 0 },
    ]);
    expect(res.statusCode).toBe(400);
  });

  it('rechaza con 409 volver a corregir un intento cerrado', async () => {
    const quiz = await startQuiz();
    const answers = quiz.questions.map((q) => ({ questionId: q.id, selectedOption: 0 }));
    expect((await submit(quiz.attemptId, answers)).statusCode).toBe(200);
    expect((await submit(quiz.attemptId, answers)).statusCode).toBe(409);
  });

  it('devuelve 404 al corregir el intento de otro usuario', async () => {
    const quiz = await startQuiz();
    const res = await submit(
      quiz.attemptId,
      [{ questionId: quiz.questions[0]!.id, selectedOption: 0 }],
      otherCookie,
    );
    expect(res.statusCode).toBe(404);
  });
});
