/**
 * Carga el banco CCSE (`ccse/questions.json`) en la base. Se puede repetir (SPEC 21).
 *
 * Son preguntas de práctica escritas para Lexia, no las oficiales del Instituto Cervantes.
 */
import { readFileSync } from 'node:fs';
import { CCSE_BANK_YEAR, createDb, syncCcseBank, type CcseBankQuestion } from '../src/index.js';

const file = new URL('./ccse/questions.json', import.meta.url);

async function seed() {
  try {
    process.loadEnvFile();
  } catch {
    // Sin .env (Docker, CI): las variables ya vienen del entorno.
  }
  if (!process.env.DATABASE_URL) throw new Error('Falta DATABASE_URL');
  const questions = JSON.parse(readFileSync(file, 'utf-8')) as CcseBankQuestion[];
  const db = createDb(process.env.DATABASE_URL);
  await db.transaction((tx) => syncCcseBank(tx, questions));

  const reviewed = questions.filter((q) => q.reviewedFor === CCSE_BANK_YEAR).length;
  console.log(
    `${questions.length} preguntas cargadas; ${reviewed} revisadas para ${CCSE_BANK_YEAR}.`,
  );
  if (reviewed < 25) {
    console.warn('El simulacro necesita al menos 25 revisadas. Revisalas con: pnpm ccse:review');
  }
}

seed()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });
