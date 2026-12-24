import { CCSE_BANK_YEAR, createDb, schema } from '@lexia/db';
import { and, asc, desc, eq, exists, isNotNull, isNull, sql } from 'drizzle-orm';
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

type CcseQuestionRow = typeof schema.ccseQuestions.$inferSelect;

/** Preguntas que una persona revisó para el año del banco, en orden aleatorio (SPEC 21). */
async function loadApprovedQuestions(db: CoreDb): Promise<CcseQuestionRow[]> {
  return db
    .select()
    .from(schema.ccseQuestions)
    .where(
      and(
        eq(schema.ccseQuestions.verifiedByHuman, true),
        eq(schema.ccseQuestions.validYear, CCSE_BANK_YEAR),
      ),
    )
    .orderBy(sql`RANDOM()`);
}

async function createAttempt(
  db: CoreDb,
  userId: string,
  kind: 'exam' | 'practice',
  rawQuestions: CcseQuestionRow[],
): Promise<CCSEQuizResult> {
  // El intento y sus preguntas se guardan juntos: sin las filas, el intento no se puede retomar.
  const attemptId = await db.transaction(async (tx) => {
    const [attempt] = await tx
      .insert(schema.ccseAttempts)
      .values({ userId, kind, quizSize: rawQuestions.length, maxScore: rawQuestions.length })
      .returning({ id: schema.ccseAttempts.id });
    await tx.insert(schema.ccseAttemptQuestions).values(
      rawQuestions.map((q, position) => ({
        attemptId: attempt!.id,
        questionId: q.id,
        position,
        questionText: q.questionText,
        options: q.options,
        correctOption: q.correctOption,
        category: q.category,
        source: q.source,
      })),
    );
    return attempt!.id;
  });

  await logCcseAction(
    kind === 'exam' ? 'generate_quiz' : 'generate_practice',
    userId,
    'write:ccse_attempts',
    { quizSize: rawQuestions.length, attemptId },
  );

  return {
    attemptId,
    questions: rawQuestions.map((q) => ({
      id: q.id,
      questionText: q.questionText,
      options: q.options,
      category: q.category,
      difficulty: q.difficulty,
    })),
  };
}

export async function generateCcseQuiz(userId: string, size = 25): Promise<CCSEQuizResult> {
  const db = getCoreDb();
  if (!db) return { attemptId: '', questions: [] };

  try {
    const available = await loadApprovedQuestions(db);
    const rawQuestions = pickExamQuestions(available, size);
    if (rawQuestions.length === 0) {
      console.error(
        `[ccse] faltan preguntas revisadas para ${CCSE_BANK_YEAR}: hay ${available.length} y el simulacro usa ${size}`,
      );
      return { attemptId: '', questions: [] };
    }
    return await createAttempt(db, userId, 'exam', rawQuestions);
  } catch (err) {
    console.error('[ccse] generateCcseQuiz error:', String(err));
    return { attemptId: '', questions: [] };
  }
}

// ---------------------------------------------------------------------------
// Historial y práctica de errores (SPEC 22).
// ---------------------------------------------------------------------------

const PRACTICE_MAX_SIZE = 10;
/** Aciertos seguidos para que una pregunta fallada deje de aparecer en la práctica. */
const CORRECT_STREAK_TO_CLEAR = 2;

async function loadPendingMistakes(db: CoreDb, userId: string): Promise<CcseQuestionRow[]> {
  const q = schema.ccseAttemptQuestions;
  const answered = await db
    .select({ questionId: q.questionId, isCorrect: q.isCorrect })
    .from(q)
    .innerJoin(schema.ccseAttempts, eq(schema.ccseAttempts.id, q.attemptId))
    .where(and(eq(schema.ccseAttempts.userId, userId), isNotNull(q.isCorrect)))
    .orderBy(asc(schema.ccseAttempts.createdAt));

  // Aciertos seguidos desde el último fallo; solo están las preguntas falladas alguna vez.
  const streaks = new Map<string, number>();
  for (const { questionId, isCorrect } of answered) {
    if (!isCorrect) streaks.set(questionId, 0);
    else if (streaks.has(questionId)) streaks.set(questionId, streaks.get(questionId)! + 1);
  }

  const approved = await loadApprovedQuestions(db);
  return approved.filter((row) => {
    const streak = streaks.get(row.id);
    return streak !== undefined && streak < CORRECT_STREAK_TO_CLEAR;
  });
}

export async function countCcseMistakes(userId: string): Promise<number> {
  return (await loadPendingMistakes(requireDb(), userId)).length;
}

/** Crea una práctica con hasta 10 preguntas falladas, o devuelve `null` si no hay ninguna. */
export async function generateCcsePractice(userId: string): Promise<CCSEQuizResult | null> {
  const db = requireDb();
  const pending = await loadPendingMistakes(db, userId);
  if (pending.length === 0) return null;
  return createAttempt(db, userId, 'practice', pending.slice(0, PRACTICE_MAX_SIZE));
}

export interface CcseAttemptSummary {
  id: string;
  kind: 'exam' | 'practice';
  score: number;
  maxScore: number;
  passed: boolean;
  completedAt: Date;
}

export interface CcseAttemptDetail extends CcseAttemptSummary {
  questions: Array<{
    id: string;
    questionText: string;
    options: string[];
    category: string;
    source: string | null;
    correctOption: number;
    selectedOption: number | null;
    isCorrect: boolean;
  }>;
}

/** Intentos terminados del usuario. Los abiertos y los abandonados no tienen puntaje. */
async function findFinishedAttempts(
  db: CoreDb,
  userId: string,
  filter: { attemptId?: string; limit: number },
): Promise<CcseAttemptSummary[]> {
  const t = schema.ccseAttempts;
  const rows = await db
    .select()
    .from(t)
    .where(
      and(
        eq(t.userId, userId),
        isNotNull(t.completedAt),
        isNotNull(t.score),
        filter.attemptId ? eq(t.id, filter.attemptId) : undefined,
      ),
    )
    .orderBy(desc(t.completedAt))
    .limit(filter.limit);
  return rows.map((r) => ({
    id: r.id,
    kind: r.kind,
    score: r.score!,
    maxScore: r.maxScore,
    passed: r.maxScore > 0 && r.score! / r.maxScore >= CCSE_PASS_RATIO,
    completedAt: r.completedAt!,
  }));
}

export async function listCcseAttempts(userId: string, limit = 50): Promise<CcseAttemptSummary[]> {
  return findFinishedAttempts(requireDb(), userId, { limit });
}

/** Solo de un intento propio y terminado: uno abierto mostraría las respuestas correctas. */
export async function getCcseAttemptDetail(
  userId: string,
  attemptId: string,
): Promise<CcseAttemptDetail | null> {
  const db = requireDb();
  const [attempt] = await findFinishedAttempts(db, userId, { attemptId, limit: 1 });
  if (!attempt) return null;

  const q = schema.ccseAttemptQuestions;
  const rows = await db.select().from(q).where(eq(q.attemptId, attemptId)).orderBy(asc(q.position));
  return {
    ...attempt,
    questions: rows.map((r) => ({
      id: r.questionId,
      questionText: r.questionText,
      options: r.options,
      category: r.category,
      source: r.source,
      correctOption: r.correctOption,
      selectedOption: r.selectedOption,
      isCorrect: r.isCorrect === true,
    })),
  };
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
      correctOption: schema.ccseAttemptQuestions.correctOption,
    })
    .from(schema.ccseAttemptQuestions)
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
        // Las prácticas de errores son de la página web: el chat solo retoma simulacros.
        eq(t.kind, 'exam'),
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
      questionText: q.questionText,
      options: q.options,
    })
    .from(q)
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
          options: pending.options,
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

  const q = schema.ccseAttemptQuestions;
  const [question] = await db
    .select({ correctOption: q.correctOption, source: q.source })
    .from(q)
    .where(and(eq(q.attemptId, attemptId), eq(q.questionId, questionId)));
  if (!question) return { ok: false, error: 'NOT_CURRENT_QUESTION' };
  const isCorrect = selectedOption === question.correctOption;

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
