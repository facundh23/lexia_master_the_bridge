import { CCSE_BANK_YEAR, createDb, schema } from '@lexia/db';
import { and, asc, desc, eq, exists, isNull, sql } from 'drizzle-orm';
import { logAgentAction } from '../../nhi/auditLogger.js';
import { AGENT_IDENTITIES } from '../../nhi/agentIdentities.js';
import { pickExamQuestions } from './selection.js';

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
    // Solo las que una persona revisó para el año del banco (SPEC 21).
    const available = await db
      .select()
      .from(schema.ccseQuestions)
      .where(
        and(
          eq(schema.ccseQuestions.verifiedByHuman, true),
          eq(schema.ccseQuestions.validYear, CCSE_BANK_YEAR),
        ),
      )
      .orderBy(sql`RANDOM()`);
    const rawQuestions = pickExamQuestions(available, size);
    if (rawQuestions.length === 0) {
      console.error(
        `[ccse] faltan preguntas revisadas para ${CCSE_BANK_YEAR}: hay ${available.length} y el simulacro usa ${size}`,
      );
      return { attemptId: '', questions: [] };
    }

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

// ---------------------------------------------------------------------------
// Estado del simulacro en el chat (SPEC 03). Una pregunta por mensaje: el intento
// vive en la base y se recupera por userId, nunca por un attemptId del historial.
// ---------------------------------------------------------------------------

export interface CcseQuestionView {
  questionId: string;
  position: number;
  questionText: string;
  options: string[];
}

export interface ActiveCcseAttempt {
  attemptId: string;
  total: number;
  answered: number;
  correct: number;
  nextQuestion: CcseQuestionView | null;
}

export type StartCcseResult =
  | { ok: true; attempt: ActiveCcseAttempt }
  | { ok: false; error: 'ACTIVE_ATTEMPT_EXISTS'; active: ActiveCcseAttempt }
  | { ok: false; error: 'NO_QUESTIONS' };

export interface AnswerCcseResult {
  isCorrect: boolean;
  selectedOption: number;
  correctOption: number;
  correctOptionText: string;
  source: string | null;
  progress: { answered: number; total: number; correct: number };
  nextQuestion: CcseQuestionView | null;
  finished: { score: number; maxScore: number; passed: boolean } | null;
}

export type AnswerCcseOutcome =
  | ({ ok: true } & AnswerCcseResult)
  | { ok: false; error: 'NO_ACTIVE_ATTEMPT' | 'NOT_CURRENT_QUESTION' | 'INVALID_OPTION' };

export type AbandonCcseOutcome =
  | { ok: true; attemptId: string }
  | { ok: false; error: 'NO_ACTIVE_ATTEMPT' };

type CoreDb = NonNullable<ReturnType<typeof getCoreDb>>;

function requireDb(): CoreDb {
  const db = getCoreDb();
  if (!db) throw new Error('DATABASE_URL no configurada');
  return db;
}

/**
 * Intento activo: el más reciente sin completedAt y con al menos una pregunta sin responder.
 * Los intentos abiertos anteriores a SPEC 03 no guardaban sus preguntas y quedan fuera.
 */
async function findActiveAttemptId(db: CoreDb, userId: string): Promise<string | null> {
  const t = schema.ccseAttempts;
  const q = schema.ccseAttemptQuestions;
  const [row] = await db
    .select({ id: t.id })
    .from(t)
    .where(
      and(
        eq(t.userId, userId),
        isNull(t.completedAt),
        exists(
          db
            .select({ one: sql`1` })
            .from(q)
            .where(and(eq(q.attemptId, t.id), isNull(q.selectedOption))),
        ),
      ),
    )
    .orderBy(desc(t.createdAt))
    .limit(1);
  return row?.id ?? null;
}

async function loadAttemptState(db: CoreDb, attemptId: string): Promise<ActiveCcseAttempt> {
  const q = schema.ccseAttemptQuestions;
  const rows = await db
    .select({
      questionId: q.questionId,
      position: q.position,
      selectedOption: q.selectedOption,
      isCorrect: q.isCorrect,
      questionText: schema.ccseQuestions.questionText,
      options: schema.ccseQuestions.options,
    })
    .from(q)
    .innerJoin(schema.ccseQuestions, eq(schema.ccseQuestions.id, q.questionId))
    .where(eq(q.attemptId, attemptId))
    .orderBy(asc(q.position));

  const pending = rows.find((r) => r.selectedOption === null);
  return {
    attemptId,
    total: rows.length,
    answered: rows.filter((r) => r.selectedOption !== null).length,
    correct: rows.filter((r) => r.isCorrect === true).length,
    nextQuestion: pending
      ? {
          questionId: pending.questionId,
          position: pending.position,
          questionText: pending.questionText,
          options: pending.options as string[],
        }
      : null,
  };
}

export async function getActiveCcseAttempt(userId: string): Promise<ActiveCcseAttempt | null> {
  const db = requireDb();
  const attemptId = await findActiveAttemptId(db, userId);
  return attemptId ? loadAttemptState(db, attemptId) : null;
}

/** Nunca pisa un intento abierto: el agente tiene que preguntar si retomarlo o abandonarlo. */
export async function startCcseAttempt(userId: string, size = 25): Promise<StartCcseResult> {
  const db = requireDb();
  const active = await getActiveCcseAttempt(userId);
  if (active) return { ok: false, error: 'ACTIVE_ATTEMPT_EXISTS', active };

  const quiz = await generateCcseQuiz(userId, size);
  if (!quiz.attemptId) return { ok: false, error: 'NO_QUESTIONS' };
  return { ok: true, attempt: await loadAttemptState(db, quiz.attemptId) };
}

/** Solo acepta la pregunta pendiente actual: no se puede responder fuera de orden ni dos veces. */
export async function answerCcseQuestion(
  userId: string,
  questionId: string,
  selectedOption: number,
): Promise<AnswerCcseOutcome> {
  const db = requireDb();
  const attemptId = await findActiveAttemptId(db, userId);
  if (!attemptId) return { ok: false, error: 'NO_ACTIVE_ATTEMPT' };

  const before = await loadAttemptState(db, attemptId);
  const current = before.nextQuestion;
  if (!current || current.questionId !== questionId) {
    return { ok: false, error: 'NOT_CURRENT_QUESTION' };
  }
  if (
    !Number.isInteger(selectedOption) ||
    selectedOption < 0 ||
    selectedOption >= current.options.length
  ) {
    return { ok: false, error: 'INVALID_OPTION' };
  }

  const [question] = await db
    .select({
      correctOption: schema.ccseQuestions.correctOption,
      source: schema.ccseQuestions.source,
    })
    .from(schema.ccseQuestions)
    .where(eq(schema.ccseQuestions.id, questionId));
  if (!question) return { ok: false, error: 'NOT_CURRENT_QUESTION' };
  const isCorrect = selectedOption === question.correctOption;

  const q = schema.ccseAttemptQuestions;
  const recorded = await db.transaction(async (tx) => {
    // `selected_option IS NULL` evita registrar dos veces la misma pregunta
    // si llegan dos mensajes a la vez.
    const rows = await tx
      .update(q)
      .set({ selectedOption, isCorrect })
      .where(
        and(eq(q.attemptId, attemptId), eq(q.questionId, questionId), isNull(q.selectedOption)),
      )
      .returning({ id: q.id });
    if (rows.length === 0) return false;

    const [counts] = await tx
      .select({
        pending: sql<number>`count(*) filter (where ${q.selectedOption} is null)::int`,
        score: sql<number>`count(*) filter (where ${q.isCorrect})::int`,
      })
      .from(q)
      .where(eq(q.attemptId, attemptId));
    if (counts && counts.pending === 0) {
      await tx
        .update(schema.ccseAttempts)
        .set({ score: counts.score, completedAt: new Date() })
        .where(eq(schema.ccseAttempts.id, attemptId));
    }
    return true;
  });
  if (!recorded) return { ok: false, error: 'NOT_CURRENT_QUESTION' };

  const after = await loadAttemptState(db, attemptId);
  const finished = after.nextQuestion
    ? null
    : {
        score: after.correct,
        maxScore: after.total,
        passed: after.total > 0 && after.correct / after.total >= CCSE_PASS_RATIO,
      };

  await logCcseAction('answer_question', userId, 'write:ccse_attempts', {
    attemptId,
    position: current.position,
    isCorrect,
    finished: finished !== null,
  });

  return {
    ok: true,
    isCorrect,
    selectedOption,
    correctOption: question.correctOption,
    correctOptionText: current.options[question.correctOption] ?? '',
    source: question.source,
    progress: { answered: after.answered, total: after.total, correct: after.correct },
    nextQuestion: after.nextQuestion,
    finished,
  };
}

/** Un abandono se distingue de un intento terminado porque queda sin puntaje. */
export async function abandonCcseAttempt(userId: string): Promise<AbandonCcseOutcome> {
  const db = requireDb();
  const attemptId = await findActiveAttemptId(db, userId);
  if (!attemptId) return { ok: false, error: 'NO_ACTIVE_ATTEMPT' };

  await db
    .update(schema.ccseAttempts)
    .set({ completedAt: new Date(), score: null })
    .where(eq(schema.ccseAttempts.id, attemptId));

  await logCcseAction('abandon_quiz', userId, 'write:ccse_attempts', { attemptId });
  return { ok: true, attemptId };
}
