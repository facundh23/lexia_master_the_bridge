import { and, isNotNull, notInArray } from 'drizzle-orm';
import type { Database } from './client.js';
import { ccseQuestions } from './schema/ccse.js';

/**
 * Año del banco de preguntas en uso (SPEC 21). Se cambia a mano en la revisión anual, junto con
 * `questions.json`: si dependiera de la fecha, el simulacro se quedaría vacío cada 1 de enero.
 */
export const CCSE_BANK_YEAR = 2027;

export interface CcseBankQuestion {
  id: string;
  /** Tarea del examen, de 1 a 5. La 2 es de verdadero o falso. */
  task: number;
  question: string;
  options: string[];
  /** Índice de la opción correcta. */
  correct: number;
  source: string;
  /** El dato puede cambiar de un año a otro (población, trámites, organismos…). */
  changes: boolean;
  /** Año para el que una persona la aprobó. `null`: sin revisar, no sale en el simulacro. */
  reviewedFor: number | null;
}

export const CCSE_TASKS: Record<number, string> = {
  1: 'gobierno',
  2: 'derechos',
  3: 'territorio',
  4: 'cultura e historia',
  5: 'sociedad',
};

export function findCcseBankErrors(questions: CcseBankQuestion[]): string[] {
  const errors: string[] = [];
  const ids = new Set<string>();
  const texts = new Set<string>();
  for (const q of questions) {
    const isTrueFalse = q.options.join('|') === 'Verdadero|Falso';
    if (ids.has(q.id)) errors.push(`${q.id}: identificador repetido`);
    if (texts.has(q.question)) errors.push(`${q.id}: pregunta repetida`);
    if (!CCSE_TASKS[q.task]) errors.push(`${q.id}: tarea desconocida`);
    else if ((q.task === 2) !== isTrueFalse) {
      errors.push(`${q.id}: solo la tarea 2 es de verdadero o falso`);
    } else if (!isTrueFalse && q.options.length !== 3) {
      errors.push(`${q.id}: tiene que haber tres opciones`);
    }
    if (new Set(q.options).size !== q.options.length) errors.push(`${q.id}: opciones repetidas`);
    if (q.options[q.correct] === undefined) errors.push(`${q.id}: respuesta fuera de rango`);
    if (!q.source.trim()) errors.push(`${q.id}: falta la fuente`);
    ids.add(q.id);
    texts.add(q.question);
  }
  return errors;
}

/**
 * Deja la base igual que el archivo: crea, actualiza y retira. Se puede repetir. No borra filas,
 * porque los simulacros guardados apuntan a ellas.
 */
export async function syncCcseBank(
  db: Pick<Database, 'insert' | 'update'>,
  questions: CcseBankQuestion[],
): Promise<void> {
  const errors = findCcseBankErrors(questions);
  if (errors.length > 0) throw new Error(`Banco CCSE con errores:\n${errors.join('\n')}`);
  if (questions.length === 0) throw new Error('El banco CCSE está vacío');

  for (const q of questions) {
    const values = {
      questionText: q.question,
      options: q.options,
      correctOption: q.correct,
      category: CCSE_TASKS[q.task]!,
      examTask: q.task,
      source: q.source,
      validYear: q.reviewedFor,
      verifiedByHuman: q.reviewedFor !== null,
    };
    await db
      .insert(ccseQuestions)
      .values({ slug: q.id, ...values })
      .onConflictDoUpdate({ target: ccseQuestions.slug, set: values });
  }

  await db
    .update(ccseQuestions)
    .set({ validYear: null, verifiedByHuman: false })
    .where(
      and(
        isNotNull(ccseQuestions.slug),
        notInArray(
          ccseQuestions.slug,
          questions.map((q) => q.id),
        ),
      ),
    );
}
