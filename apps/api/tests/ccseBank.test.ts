import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { eq, inArray } from 'drizzle-orm';
import {
  CCSE_BANK_YEAR,
  createDb,
  findCcseBankErrors,
  schema,
  syncCcseBank,
  type CcseBankQuestion,
} from '@lexia/db';

const bank = JSON.parse(
  readFileSync(resolve(__dirname, '../../../packages/db/seeds/ccse/questions.json'), 'utf-8'),
) as CcseBankQuestion[];

const question = (over: Partial<CcseBankQuestion> = {}): CcseBankQuestion => ({
  id: 'test-001',
  task: 1,
  question: '¿Pregunta?',
  options: ['A', 'B', 'C'],
  correct: 0,
  source: 'Fuente',
  changes: false,
  reviewedFor: null,
  ...over,
});

describe('Banco CCSE — archivo de preguntas (SPEC 21)', () => {
  it('no tiene errores de formato', () => {
    expect(findCcseBankErrors(bank)).toEqual([]);
  });

  it('mantiene las proporciones del examen (10, 3, 2, 3 y 7 de 25)', () => {
    const counts = [1, 2, 3, 4, 5].map((t) => bank.filter((q) => q.task === t).length);
    expect(counts.map((n) => (n * 25) / bank.length)).toEqual([10, 3, 2, 3, 7]);
  });

  it('la respuesta correcta no está casi siempre en la misma posición', () => {
    const multiple = bank.filter((q) => q.options.length === 3);
    for (const position of [0, 1, 2]) {
      const share = multiple.filter((q) => q.correct === position).length / multiple.length;
      expect(share).toBeGreaterThan(0.25);
      expect(share).toBeLessThan(0.42);
    }
  });

  it.each([
    ['identificador repetido', [question(), question({ question: '¿Otra?' })]],
    ['pregunta repetida', [question(), question({ id: 'test-002' })]],
    ['índice fuera de rango', [question({ correct: 3 })]],
    ['opciones repetidas', [question({ options: ['A', 'A', 'B'] })]],
    ['cuatro opciones', [question({ options: ['A', 'B', 'C', 'D'] })]],
    ['tarea 2 sin verdadero o falso', [question({ task: 2 })]],
    ['sin fuente', [question({ source: ' ' })]],
  ])('detecta: %s', (_name, questions) => {
    expect(findCcseBankErrors(questions)).toHaveLength(1);
  });
});

describe('Banco CCSE — carga en la base (SPEC 21)', () => {
  const db = createDb(process.env.DATABASE_URL ?? '');

  /** Ejecuta dentro de una transacción que se deshace, para no tocar el banco de otros tests. */
  async function rolledBack(fn: (tx: Parameters<typeof syncCcseBank>[0]) => Promise<void>) {
    const undo = new Error('undo');
    await db
      .transaction(async (tx) => {
        await fn(tx);
        throw undo;
      })
      .catch((err) => {
        if (err !== undo) throw err;
      });
  }

  it('se puede repetir sin duplicar, actualiza los cambios y retira lo que ya no está', async () => {
    await rolledBack(async (tx) => {
      const t = schema.ccseQuestions;
      const rows = () =>
        tx
          .select()
          .from(t)
          .where(inArray(t.slug, ['test-001', 'test-002']))
          .orderBy(t.slug);
      const reviewed = { reviewedFor: CCSE_BANK_YEAR };

      await syncCcseBank(tx, [
        question(reviewed),
        question({ id: 'test-002', question: '¿Otra?', ...reviewed }),
      ]);
      const first = await rows();
      expect(first).toHaveLength(2);
      expect(first[0]).toMatchObject({ validYear: CCSE_BANK_YEAR, verifiedByHuman: true });

      await syncCcseBank(tx, [question({ question: '¿Corregida?', ...reviewed })]);
      const second = await rows();
      expect(second.map((r) => r.id)).toEqual(first.map((r) => r.id));
      expect(second[0]!.questionText).toBe('¿Corregida?');
      // Retirada, no borrada: puede haber intentos que la usen.
      expect(second[1]).toMatchObject({ validYear: null, verifiedByHuman: false });
    });
  });

  it('una pregunta sin revisar se guarda, pero sin año', async () => {
    await rolledBack(async (tx) => {
      await syncCcseBank(tx, [question()]);
      const [row] = await tx
        .select()
        .from(schema.ccseQuestions)
        .where(eq(schema.ccseQuestions.slug, 'test-001'));
      expect(row).toMatchObject({ validYear: null, verifiedByHuman: false });
    });
  });

  it('no carga un banco con errores', async () => {
    await expect(syncCcseBank(db, [question({ correct: 9 })])).rejects.toThrow(/test-001/);
  });
});
