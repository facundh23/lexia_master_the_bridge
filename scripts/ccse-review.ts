#!/usr/bin/env tsx
/**
 * Revisión humana del banco CCSE, pregunta por pregunta (SPEC 21).
 * Run: pnpm ccse:review
 *
 * Guarda cada decisión en packages/db/seeds/ccse/questions.json. Después: pnpm ccse:seed.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline/promises';
import { CCSE_BANK_YEAR, type CcseBankQuestion } from '../packages/db/src/ccseBank.js';

const file = new URL('../packages/db/seeds/ccse/questions.json', import.meta.url);
const bank = JSON.parse(readFileSync(file, 'utf-8')) as CcseBankQuestion[];
const pending = bank.filter((q) => q.reviewedFor !== CCSE_BANK_YEAR);

async function review() {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  let approved = 0;

  console.log(`${pending.length} de ${bank.length} sin revisar para ${CCSE_BANK_YEAR}.`);
  console.log('s = es correcta · n = la dejo para corregir · q = salir\n');

  for (const [i, q] of pending.entries()) {
    console.log(
      `[${i + 1}/${pending.length}] ${q.id}${q.changes ? '  ⚠️  puede cambiar cada año' : ''}`,
    );
    console.log(q.question);
    q.options.forEach((option, index) =>
      console.log(`  ${index === q.correct ? '✅' : '  '} ${option}`),
    );
    console.log(`Fuente: ${q.source}`);

    let answer = '';
    while (!['s', 'n', 'q'].includes(answer)) {
      answer = (await rl.question('¿Correcta? (s/n/q) ')).trim().toLowerCase();
    }
    console.log();
    if (answer === 'q') break;
    if (answer === 's') {
      q.reviewedFor = CCSE_BANK_YEAR;
      approved += 1;
      writeFileSync(file, `${JSON.stringify(bank, null, 2)}\n`);
    }
  }

  rl.close();
  console.log(`${approved} aprobadas. Cargalas en la base con: pnpm ccse:seed`);
}

review().catch((err) => {
  console.error(err);
  process.exit(1);
});
