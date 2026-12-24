import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { eq, inArray } from 'drizzle-orm';
import { CCSE_BANK_YEAR, createDb, schema } from '@lexia/db';
import { getActiveCcseAttempt } from '@lexia/core';
import { buildServer } from '../src/server.js';

// Historial y práctica de errores (SPEC 22), contra Postgres real.
const SIZE = 5;

describe('CCSE API — historial y errores', () => {
  let app: FastifyInstance;
  const db = createDb(process.env.DATABASE_URL ?? '');
  const stamp = Date.now();
  const emails: string[] = [];
  let seededIds: string[] = [];

  async function signUp(name: string) {
    const email = `ccse-history-${name}-${stamp}@lexia.local`;
    emails.push(email);
    const res = await app.inject({
      method: 'POST',
      url: '/api/auth/sign-up/email',
      payload: { email, password: 'TestPassword123!', name, acceptedLegal: true },
    });
    const setCookie = res.headers['set-cookie'];
    return {
      cookie: Array.isArray(setCookie) ? setCookie[0]! : (setCookie ?? ''),
      id: res.json().user.id as string,
    };
  }
  type User = Awaited<ReturnType<typeof signUp>>;

  const get = (user: User, url: string) =>
    app.inject({ method: 'GET', url, headers: { cookie: user.cookie } });
  const post = (user: User, url: string, payload: object = {}) =>
    app.inject({ method: 'POST', url, headers: { cookie: user.cookie }, payload });

  interface Quiz {
    attemptId: string;
    questions: Array<{ id: string }>;
  }
  const startExam = async (user: User): Promise<Quiz> =>
    (await post(user, '/api/ccse/quiz', { size: SIZE })).json();
  const startPractice = async (user: User): Promise<Quiz> =>
    (await post(user, '/api/ccse/practice')).json();
  const mistakes = async (user: User): Promise<number> =>
    (await get(user, '/api/ccse/mistakes')).json().count;

  /** Responde todo el intento; falla las primeras `wrong` preguntas. */
  async function submit(user: User, quiz: Quiz, wrong: number) {
    const rows = await db
      .select()
      .from(schema.ccseAttemptQuestions)
      .where(eq(schema.ccseAttemptQuestions.attemptId, quiz.attemptId));
    const correct = new Map(rows.map((r) => [r.questionId, r.correctOption]));
    const res = await post(user, `/api/ccse/attempts/${quiz.attemptId}/submit`, {
      answers: quiz.questions.map((q, i) => ({
        questionId: q.id,
        selectedOption: i < wrong ? (correct.get(q.id)! + 1) % 3 : correct.get(q.id)!,
      })),
    });
    expect(res.statusCode).toBe(200);
  }

  beforeAll(async () => {
    app = await buildServer();
    await app.ready();
    const inserted = await db
      .insert(schema.ccseQuestions)
      .values(
        Array.from({ length: SIZE }, (_, i) => ({
          questionText: `Pregunta de historial ${stamp}-${i}`,
          options: ['A', 'B', 'C'],
          correctOption: i % 3,
          category: 'test',
          examTask: 1,
          verifiedByHuman: true,
          validYear: CCSE_BANK_YEAR,
          source: 'Fuente de test',
        })),
      )
      .returning({ id: schema.ccseQuestions.id });
    seededIds = inserted.map((r) => r.id);
  });

  afterAll(async () => {
    await db.delete(schema.users).where(inArray(schema.users.email, emails));
    await db.delete(schema.ccseQuestions).where(inArray(schema.ccseQuestions.id, seededIds));
    await app.close();
  });

  it('el historial muestra los simulacros terminados, no los abiertos', async () => {
    const user = await signUp('list');
    await startExam(user);
    const quiz = await startExam(user);
    await submit(user, quiz, 3);

    const { attempts } = (await get(user, '/api/ccse/history')).json();
    expect(attempts).toHaveLength(1);
    expect(attempts[0]).toMatchObject({
      id: quiz.attemptId,
      kind: 'exam',
      score: 2,
      maxScore: SIZE,
      passed: false,
    });
  });

  it('el detalle conserva la pregunta como la vio la persona, aunque el banco cambie', async () => {
    const user = await signUp('detail');
    const quiz = await startExam(user);
    await submit(user, quiz, 1);
    const url = `/api/ccse/attempts/${quiz.attemptId}`;
    const before = (await get(user, url)).json();
    expect(before.questions).toHaveLength(SIZE);
    expect(before.questions[0]).toMatchObject({ isCorrect: false, options: ['A', 'B', 'C'] });

    const [original] = await db
      .select()
      .from(schema.ccseQuestions)
      .where(eq(schema.ccseQuestions.id, quiz.questions[0]!.id));
    await db
      .update(schema.ccseQuestions)
      .set({ questionText: 'Cambiada', options: ['X', 'Y', 'Z'] })
      .where(eq(schema.ccseQuestions.id, original!.id));
    const after = (await get(user, url)).json();
    await db
      .update(schema.ccseQuestions)
      .set({ questionText: original!.questionText, options: original!.options })
      .where(eq(schema.ccseQuestions.id, original!.id));

    expect(after).toEqual(before);
  });

  it('no muestra intentos ajenos, sin terminar o inexistentes', async () => {
    const owner = await signUp('owner');
    const other = await signUp('other');
    const done = await startExam(owner);
    await submit(owner, done, 0);
    const open = await startExam(owner);

    expect((await get(other, `/api/ccse/attempts/${done.attemptId}`)).statusCode).toBe(404);
    // Un intento abierto mostraría las respuestas correctas.
    expect((await get(owner, `/api/ccse/attempts/${open.attemptId}`)).statusCode).toBe(404);
    expect((await get(owner, '/api/ccse/attempts/no-es-un-id')).statusCode).toBe(404);
    expect((await get(other, '/api/ccse/history')).json().attempts).toEqual([]);
  });

  it('sin errores no hay práctica', async () => {
    const user = await signUp('clean');
    expect(await mistakes(user)).toBe(0);
    expect((await post(user, '/api/ccse/practice')).statusCode).toBe(409);
  });

  it('una pregunta fallada sale de la práctica tras dos aciertos seguidos', async () => {
    const user = await signUp('practice');
    const exam = await startExam(user);
    await submit(user, exam, 2);
    const failed = exam.questions.slice(0, 2).map((q) => q.id);
    expect(await mistakes(user)).toBe(2);

    const first = await startPractice(user);
    expect(first.questions.map((q) => q.id).sort()).toEqual([...failed].sort());
    await submit(user, first, 0);
    expect(await mistakes(user)).toBe(2);

    // Falla una de nuevo: su cuenta de aciertos vuelve a empezar.
    await submit(user, await startPractice(user), 1);
    expect(await mistakes(user)).toBe(1);

    await submit(user, await startPractice(user), 0);
    expect(await mistakes(user)).toBe(1);
    await submit(user, await startPractice(user), 0);
    expect(await mistakes(user)).toBe(0);

    const { attempts } = (await get(user, '/api/ccse/history')).json();
    expect(attempts.filter((a: { kind: string }) => a.kind === 'practice')).toHaveLength(4);
  });

  it('una pregunta retirada del banco no se practica', async () => {
    const user = await signUp('retired');
    const exam = await startExam(user);
    await submit(user, exam, 1);
    const id = exam.questions[0]!.id;
    const setYear = (validYear: number | null) =>
      db.update(schema.ccseQuestions).set({ validYear }).where(eq(schema.ccseQuestions.id, id));
    await setYear(null);
    const count = await mistakes(user);
    await setYear(CCSE_BANK_YEAR);
    expect(count).toBe(0);
  });

  it('una práctica abierta en la web no se retoma en el chat', async () => {
    const user = await signUp('chat');
    await submit(user, await startExam(user), 1);
    await startPractice(user);
    expect(await getActiveCcseAttempt(user.id)).toBeNull();
  });

  it.each(['/api/ccse/history', '/api/ccse/mistakes'])('%s exige sesión', async (url) => {
    expect((await app.inject({ method: 'GET', url })).statusCode).toBe(401);
  });
});
