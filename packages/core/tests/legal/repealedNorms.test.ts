import { describe, expect, it } from 'vitest';
import { REPEALED_NORMS, findRepealedNorms } from '../../src/legal/repealedNorms.js';

describe('findRepealedNorms', () => {
  it.each([
    ['Según el RD 557/2011, art. 220, el CCSE…', 'RD 557/2011'],
    ['Conforme al Real Decreto 557/2011 de extranjería', 'RD 557/2011'],
    ['El plazo es de un año (art. 94 Ley 30/1992).', 'Ley 30/1992'],
    ['El antiguo RD 2393/2004 regulaba…', 'RD 2393/2004'],
  ])('detecta la norma derogada en %j', (text, name) => {
    expect(findRepealedNorms(text)).toContain(name);
  });

  it.each([
    'El RD 1004/2015 regula el procedimiento.',
    'Art. 22.1 del Código Civil: diez años.',
    'El RD 1155/2024, art. 126, exige dos años.',
    'La Ley 19/2015 fija una tasa de 100 euros.',
    'Hay 1557/2011 expedientes', // número que contiene 557/2011 sin serlo
  ])('no marca normas vigentes ni números parecidos: %j', (text) => {
    expect(findRepealedNorms(text)).toEqual([]);
  });

  it('cada norma derogada indica qué la deroga', () => {
    for (const norm of REPEALED_NORMS) {
      expect(norm.repealedBy).toMatch(/\S/);
    }
  });
});
