import { createDb, schema } from '@lexia/db';
import { and, eq, sql } from 'drizzle-orm';
import { logAgentAction } from '../../nhi/auditLogger.js';
import { AGENT_IDENTITIES } from '../../nhi/agentIdentities.js';

let _coreDb: ReturnType<typeof createDb> | null = null;

function getCoreDb() {
  if (!_coreDb && process.env.DATABASE_URL) _coreDb = createDb(process.env.DATABASE_URL);
  return _coreDb;
}

export interface CCSEQuizQuestion {
  id: string;
  questionText: string;
  options: string[];
  category: string;
  difficulty: string;
}

export interface CCSEQuizResult {
  attemptId: string;
  questions: CCSEQuizQuestion[];
}

export interface CCSEAnswer {
  questionId: string;
  selectedOption: number;
}

export interface CCSEQuestionResult {
  questionId: string;
  isCorrect: boolean;
  selectedOption: number;
  correctOption: number;
}

export interface CCSEEvalResult {
  attemptId: string;
  score: number;
  maxScore: number;
  passed: boolean;
  results: CCSEQuestionResult[];
}

export type CCSEEvalError = 'NOT_FOUND' | 'ALREADY_COMPLETED' | 'INVALID_ANSWERS';

export type CCSEEvalOutcome =
  | { ok: true; result: CCSEEvalResult }
  | { ok: false; error: CCSEEvalError };

export const CCSE_PASS_RATIO = 0.6;

async function logCcseAction(
  action: string,
  userId: string,
  scopeUsed: 'read:ccse_bank' | 'write:ccse_attempts',
  details: Record<string, unknown>,
) {
  await logAgentAction({ agentId: AGENT_IDENTITIES.ccse.id, action, userId, scopeUsed, details });
}

export async function generateCcseQuiz(userId: string, size = 25): Promise<CCSEQuizResult> {
  const db = getCoreDb();
  if (!db) return { attemptId: '', questions: [] };

  try {
    const rawQuestions = await db
      .select()
      .from(schema.ccseQuestions)
      .orderBy(sql`RANDOM()`)
      .limit(size);
    if (rawQuestions.length === 0) return { attemptId: '', questions: [] };

    // El intento y sus preguntas se guardan juntos: sin las filas, el intento no se puede retomar.
    const attemptId = await db.transaction(async (tx) => {
      const [attempt] = await tx
        .insert(schema.ccseAttempts)
        .values({ userId, quizSize: rawQuestions.length, maxScore: rawQuestions.length })
        .returning({ id: schema.ccseAttempts.id });
      await tx.insert(schema.ccseAttemptQuestions).values(
        rawQuestions.map((q, position) => ({
          attemptId: attempt!.id,
          questionId: q.id,
          position,
        })),
      );
      return attempt!.id;
    });

    await logCcseAction('generate_quiz', userId, 'write:ccse_attempts', {
      quizSize: rawQuestions.length,
      attemptId,
    });

    const questions: CCSEQuizQuestion[] = rawQuestions.map((q) => ({
      id: q.id,
      questionText: q.questionText,
      options: q.options as string[],
      category: q.category,
      difficulty: q.difficulty,
    }));

    return { attemptId, questions };
  } catch (err) {
    console.error('[ccse] generateCcseQuiz error:', String(err));
    return { attemptId: '', questions: [] };
  }
}

/**
 * Corrige un intento completo (página /quiz). Las preguntas sin responder cuentan como falladas:
 * el puntaje se calcula sobre el tamaño del intento, no sobre las respuestas enviadas.
 */
export async function evaluateCcseAnswers(
  userId: string,
  attemptId: string,
  answers: CCSEAnswer[],
): Promise<CCSEEvalOutcome> {
  const db = getCoreDb();
  if (!db) throw new Error('DATABASE_URL no configurada');

  const [attempt] = await db
    .select({
      userId: schema.ccseAttempts.userId,
      maxScore: schema.ccseAttempts.maxScore,
      completedAt: schema.ccseAttempts.completedAt,
    })
    .from(schema.ccseAttempts)
    .where(eq(schema.ccseAttempts.id, attemptId));

  if (!attempt || attempt.userId !== userId) return { ok: false, error: 'NOT_FOUND' };
  if (attempt.completedAt) return { ok: false, error: 'ALREADY_COMPLETED' };

  const rows = await db
    .select({
      questionId: schema.ccseAttemptQuestions.questionId,
      correctOption: schema.ccseQuestions.correctOption,
    })
    .from(schema.ccseAttemptQuestions)
    .innerJoin(
      schema.ccseQuestions,
      eq(schema.ccseQuestions.id, schema.ccseAttemptQuestions.questionId),
    )
    .where(eq(schema.ccseAttemptQuestions.attemptId, attemptId));
  const correctMap = new Map(rows.map((r) => [r.questionId, r.correctOption]));

  const seen = new Set<string>();
  for (const a of answers) {
    if (!correctMap.has(a.questionId) || seen.has(a.questionId)) {
      return { ok: false, error: 'INVALID_ANSWERS' };
    }
    seen.add(a.questionId);
  }

  const results: CCSEQuestionResult[] = answers.map((a) => {
    const correctOption = correctMap.get(a.questionId)!;
    return {
      questionId: a.questionId,
      isCorrect: a.selectedOption === correctOption,
      selectedOption: a.selectedOption,
      correctOption,
    };
  });

  const score = results.filter((r) => r.isCorrect).length;
  const maxScore = attempt.maxScore;
  const passed = maxScore > 0 && score / maxScore >= CCSE_PASS_RATIO;

  await db.transaction(async (tx) => {
    for (const r of results) {
      await tx
        .update(schema.ccseAttemptQuestions)
        .set({ selectedOption: r.selectedOption, isCorrect: r.isCorrect })
        .where(
          and(
            eq(schema.ccseAttemptQuestions.attemptId, attemptId),
            eq(schema.ccseAttemptQuestions.questionId, r.questionId),
          ),
        );
    }
    await tx
      .update(schema.ccseAttempts)
      .set({ score, completedAt: new Date() })
      .where(eq(schema.ccseAttempts.id, attemptId));
  });

  await logCcseAction('evaluate_quiz', userId, 'write:ccse_attempts', {
    attemptId,
    score,
    maxScore,
  });

  return { ok: true, result: { attemptId, score, maxScore, passed, results } };
}
