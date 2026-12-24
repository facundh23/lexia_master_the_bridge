import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { CCSE_BANK_YEAR, createDb, schema } from '@lexia/db';
import { eq, inArray } from 'drizzle-orm';
import {
  getActiveCcseAttempt,
  startCcseAttempt,
  answerCcseQuestion,
  abandonCcseAttempt,
} from '@lexia/core';

// Funciones de estado del simulacro CCSE en el chat (SPEC 03, paso 2), contra Postgres real.
const db = createDb(process.env.DATABASE_URL ?? '');
const SIZE = 5;
const stamp = Date.now();
const userA = `ccse-state-a-${stamp}`;
const userB = `ccse-state-b-${stamp}`;
const userC = `ccse-state-c-${stamp}`;

async function correctOptionOf(questionId: string): Promise<number> {
  const [row] = await db
    .select({ correctOption: schema.ccseQuestions.correctOption })
    .from(schema.ccseQuestions)
    .where(eq(schema.ccseQuestions.id, questionId));
  return row!.correctOption;
}

async function attemptRow(attemptId: string) {
  const [row] = await db
    .select()
    .from(schema.ccseAttempts)
    .where(eq(schema.ccseAttempts.id, attemptId));
  return row!;
}

describe('Simulacro CCSE en el chat — estado del intento', () => {
  let seededIds: string[] = [];

  beforeAll(async () => {
    await db
      .insert(schema.users)
      .values(
        [userA, userB, userC].map((id) => ({ id, email: `${id}@lexia.local`, name: 'CCSE' })),
      );
    const inserted = await db
      .insert(schema.ccseQuestions)
      .values(
        Array.from({ length: SIZE }, (_, i) => ({
          questionText: `Pregunta de estado ${stamp}-${i}`,
          options: ['A', 'B', 'C', 'D'],
          correctOption: i % 4,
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
    await db.delete(schema.users).where(inArray(schema.users.id, [userA, userB, userC]));
    await db.delete(schema.ccseQuestions).where(inArray(schema.ccseQuestions.id, seededIds));
  });

  it('sin intento abierto, no hay intento activo', async () => {
    expect(await getActiveCcseAttempt(userA)).toBeNull();
  });

  it('iniciar crea un intento con la primera pregunta pendiente y sin la respuesta correcta', async () => {
    const started = await startCcseAttempt(userA, SIZE);
    expect(started.ok).toBe(true);
    if (!started.ok) return;

    expect(started.attempt).toMatchObject({ total: SIZE, answered: 0, correct: 0 });
    expect(started.attempt.nextQuestion?.position).toBe(0);
    expect(started.attempt.nextQuestion?.options).toHaveLength(4);
    expect(started.attempt.nextQuestion).not.toHaveProperty('correctOption');
  });

  it('el intento se recupera desde la base, sin attemptId en el historial', async () => {
    const first = await getActiveCcseAttempt(userA);
    const again = await getActiveCcseAttempt(userA);
    expect(first).not.toBeNull();
    expect(again?.attemptId).toBe(first!.attemptId);
    expect(again?.nextQuestion?.questionId).toBe(first!.nextQuestion?.questionId);
  });

  it('no se puede iniciar otro intento con uno abierto', async () => {
    const active = await getActiveCcseAttempt(userA);
    const second = await startCcseAttempt(userA, SIZE);
    expect(second).toMatchObject({ ok: false, error: 'ACTIVE_ATTEMPT_EXISTS' });
    if (!second.ok && second.error === 'ACTIVE_ATTEMPT_EXISTS') {
      expect(second.active.attemptId).toBe(active!.attemptId);
    }
  });

  it('rechaza una opción fuera de rango', async () => {
    const active = await getActiveCcseAttempt(userA);
    const res = await answerCcseQuestion(userA, active!.nextQuestion!.questionId, 7);
    expect(res).toMatchObject({ ok: false, error: 'INVALID_OPTION' });
  });

  it('rechaza responder una pregunta que no es la pendiente actual', async () => {
    const active = await getActiveCcseAttempt(userA);
    const rows = await db
      .select()
      .from(schema.ccseAttemptQuestions)
      .where(eq(schema.ccseAttemptQuestions.attemptId, active!.attemptId));
    const later = rows.find((r) => r.position === 1)!;

    const res = await answerCcseQuestion(userA, later.questionId, 0);
    expect(res).toMatchObject({ ok: false, error: 'NOT_CURRENT_QUESTION' });
  });

  it('responder corrige con el dato de la base y avanza a la siguiente pregunta', async () => {
    const active = await getActiveCcseAttempt(userA);
    const question = active!.nextQuestion!;
    const correct = await correctOptionOf(question.questionId);

    const res = await answerCcseQuestion(userA, question.questionId, correct);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res).toMatchObject({
      isCorrect: true,
      selectedOption: correct,
      correctOption: correct,
      correctOptionText: question.options[correct],
      progress: { answered: 1, total: SIZE, correct: 1 },
      finished: null,
    });
    expect(res.nextQuestion?.position).toBe(1);
  });

  it('responder la última pregunta cierra el intento con puntaje', async () => {
    let last;
    let active = await getActiveCcseAttempt(userA);
    const attemptId = active!.attemptId;
    while (active?.nextQuestion) {
      // Falla a propósito: el intento acaba con 1 acierto de 5.
      const correct = await correctOptionOf(active.nextQuestion.questionId);
      last = await answerCcseQuestion(userA, active.nextQuestion.questionId, (correct + 1) % 4);
      active = await getActiveCcseAttempt(userA);
    }

    expect(last).toMatchObject({
      ok: true,
      nextQuestion: null,
      finished: { score: 1, maxScore: SIZE, passed: false },
    });
    expect(active).toBeNull();
    const row = await attemptRow(attemptId);
    expect(row.score).toBe(1);
    expect(row.completedAt).not.toBeNull();
  });

  it('abandonar cierra el intento sin puntaje y permite empezar otro', async () => {
    const started = await startCcseAttempt(userA, SIZE);
    if (!started.ok) throw new Error('no se pudo iniciar');

    const res = await abandonCcseAttempt(userA);
    expect(res).toMatchObject({ ok: true, attemptId: started.attempt.attemptId });
    expect(await getActiveCcseAttempt(userA)).toBeNull();

    const row = await attemptRow(started.attempt.attemptId);
    expect(row.score).toBeNull();
    expect(row.completedAt).not.toBeNull();

    expect((await startCcseAttempt(userA, SIZE)).ok).toBe(true);
    await abandonCcseAttempt(userA);
  });

  it('abandonar sin intento abierto devuelve NO_ACTIVE_ATTEMPT', async () => {
    expect(await abandonCcseAttempt(userB)).toMatchObject({
      ok: false,
      error: 'NO_ACTIVE_ATTEMPT',
    });
  });

  it('un usuario no ve ni responde el intento de otro', async () => {
    const started = await startCcseAttempt(userA, SIZE);
    if (!started.ok) throw new Error('no se pudo iniciar');

    expect(await getActiveCcseAttempt(userB)).toBeNull();
    const res = await answerCcseQuestion(userB, started.attempt.nextQuestion!.questionId, 0);
    expect(res).toMatchObject({ ok: false, error: 'NO_ACTIVE_ATTEMPT' });

    const stillPending = await getActiveCcseAttempt(userA);
    expect(stillPending?.answered).toBe(0);
    await abandonCcseAttempt(userA);
  });

  it('ignora intentos abiertos antiguos sin preguntas guardadas', async () => {
    await db.insert(schema.ccseAttempts).values({ userId: userC, quizSize: 25, maxScore: 25 });

    expect(await getActiveCcseAttempt(userC)).toBeNull();
    expect((await startCcseAttempt(userC, SIZE)).ok).toBe(true);
  });
});
