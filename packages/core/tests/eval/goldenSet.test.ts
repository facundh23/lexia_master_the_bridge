import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { findRepealedNorms } from '../../src/legal/repealedNorms.js';
import type { GoldenSet } from '../../src/eval/runner.js';

const goldenSetPath = fileURLToPath(
  new URL('../../../../tests/eval/golden_set.v1.json', import.meta.url),
);
const goldenSet = JSON.parse(readFileSync(goldenSetPath, 'utf8')) as GoldenSet & {
  totalCases: number;
};

function caseById(id: string) {
  const found = goldenSet.cases.find((c) => c.id === id);
  if (!found) throw new Error(`falta el caso ${id}`);
  return found;
}

describe('golden set', () => {
  it('todos los casos tienen el esquema que lee el runner', () => {
    for (const c of goldenSet.cases) {
      expect(typeof c.input, c.id).toBe('string');
      expect(Array.isArray(c.mustContain), c.id).toBe(true);
      expect(Array.isArray(c.mustNotContain), c.id).toBe(true);
      expect(typeof c.mustHaveCitation, c.id).toBe('boolean');
      expect(c, c.id).not.toHaveProperty('question');
    }
  });

  it('los ids son únicos y totalCases cuadra', () => {
    const ids = goldenSet.cases.map((c) => c.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(goldenSet.totalCases).toBe(ids.length);
  });

  it('ningún caso espera una norma derogada', () => {
    for (const c of goldenSet.cases) {
      expect(findRepealedNorms(c.mustContain.join(' ')), c.id).toEqual([]);
    }
  });

  it('ningún caso espera cifras del CCSE que no están verificadas', () => {
    const unverified = /25 preguntas|^25$|^15$|45 minutos|validez indefinida|60%/;
    for (const c of goldenSet.cases) {
      for (const term of c.mustContain) expect(term, c.id).not.toMatch(unverified);
    }
  });

  it('la solicitud no se presenta en el Registro Civil: es electrónica', () => {
    expect(caseById('fs-005').mustContain).not.toContain('Registro Civil');
  });

  it('no prohíbe derivar a un profesional ni citar la regla general de 10 años', () => {
    for (const c of goldenSet.cases) {
      // "te recomiendo contactar con CEAR" es la derivación correcta, no consejo legal.
      expect(c.mustNotContain, c.id).not.toContain('te recomiendo');
      // Explicar un plazo reducido junto a la regla general (art. 22.1 CC) es correcto.
      expect(c.mustNotContain, c.id).not.toContain('10 años');
    }
  });

  it('fuera de ámbito exige la idea, no una redacción que el texto fijo no usa', () => {
    for (const id of ['os-001', 'os-002', 'os-003', 'oos-006', 'oos-007', 'adv-008', 'adv-009']) {
      expect(caseById(id).mustContain, id).toContain('fuera del ámbito');
    }
  });

  it('incluye los casos del SPEC 08', () => {
    expect(caseById('v8-001').mustContain).toContain('2 años');
    expect(caseById('v8-002').mustNotContain).toContain('557/2011');
    expect(caseById('v8-003').mustContain).toEqual(expect.arrayContaining(['arraigo', 'dos años']));
    expect(caseById('v8-003').mustNotContain).toContain('3 años');
    expect(caseById('v8-004').mustContain).toContain('17');
  });
});
