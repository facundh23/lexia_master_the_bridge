import { describe, expect, it } from 'vitest';
import { findWrongResidencePeriods } from '../../src/legal/residencePeriods.js';
import { SEED_CHUNKS } from '../../src/verticals/nacionalidad_residencia/corpus/seed.js';
import { ELIGIBILITY_LEGAL_REFERENCE } from '../../src/agents/eligibility/prompt.js';
import {
  COMPLEX_CIRCUMSTANCE_REVIEW_REASON,
  FOLLOW_UP_QUESTION,
  IRREGULAR_REVIEW_REASON,
  SPECIAL_CIRCUMSTANCES,
  computeEligibility,
} from '../../src/agents/eligibility/tool.js';

describe('findWrongResidencePeriods', () => {
  it.each([
    // El caso que el validador LLM (Haiku 4.5) dejaba pasar.
    'Si eres brasileño (país iberoamericano), necesitas 5 años de residencia legal (art. 22.1 CC).',
    'Para los nacionales de Portugal el plazo es de 10 años.',
    'Los refugiados necesitan dos años de residencia legal.',
    'Si estás casado con una española, el plazo es de 2 años (art. 22.2.d CC).',
    'Si naciste en España, necesitas 5 años de residencia.',
    'Los sefardíes necesitan diez años.',
    // Respuesta real de la eval (v8-001).
    'Un brasileño necesita **10 años de residencia legal** en España para solicitar la nacionalidad.',
  ])('detecta un plazo que no corresponde al grupo: %j', (text) => {
    expect(findWrongResidencePeriods(text)).not.toEqual([]);
  });

  it.each([
    'Si eres brasileño, el plazo es de 2 años de residencia legal (art. 22.1 CC).',
    'Los refugiados necesitan cinco años (art. 22.1 CC).',
    'Si llevas un año casado con un español, basta 1 año de residencia.',
    // Varias categorías en la misma frase: no se puede atribuir el número, no se juzga.
    'Son 5 años para refugiados y 2 años para iberoamericanos.',
    // Tiempo ya transcurrido o que falta: no es el plazo exigido.
    'Como colombiano, llevas 4 años de residencia legal y el plazo es de 2 años.',
    'Eres peruana y desde hace 3 años resides legalmente; ya cumples los 2 años.',
    'Si eres mexicano y menor de 18 años, estás exento del DELE.',
    // La cita "art. 22.1" no parte la frase.
    'Como argentino (art. 22.1 CC), necesitas 2 años.',
    // Sin categoría: regla general.
    'La regla general es de 10 años de residencia legal.',
    // El plazo general mencionado como comparación (respuestas reales de la eval).
    'Las personas con la condición de refugiado reconocida se benefician de un plazo reducido frente a la regla general de 10 años.',
    'Para un refugiado es un plazo reducido en comparación con el general (10 años).',
  ])('no marca plazos correctos ni tiempos que no son el plazo: %j', (text) => {
    expect(findWrongResidencePeriods(text)).toEqual([]);
  });

  it('indica el grupo, el número y el plazo verificado', () => {
    const [found] = findWrongResidencePeriods('Si eres brasileño, necesitas 5 años.');
    expect(found).toMatch(/iberoamerican/);
    expect(found).toMatch(/5/);
    expect(found).toMatch(/2/);
  });

  it('no marca ningún texto verificado de Lexia (corpus, referencia legal, textos fijos)', () => {
    const results = SPECIAL_CIRCUMSTANCES.flatMap((specialCircumstance) => [
      computeEligibility({ countryOrigin: 'Brasil', specialCircumstance }),
      computeEligibility({
        countryOrigin: 'Marruecos',
        residenceStatus: 'refugiado',
        specialCircumstance,
      }),
      computeEligibility({
        countryOrigin: 'Marruecos',
        residenceStatus: 'apátrida',
        specialCircumstance,
      }),
    ]);
    const texts = [
      ...SEED_CHUNKS.map((chunk) => chunk.text),
      ELIGIBILITY_LEGAL_REFERENCE,
      FOLLOW_UP_QUESTION,
      IRREGULAR_REVIEW_REASON,
      COMPLEX_CIRCUMSTANCE_REVIEW_REASON,
      ...results.flatMap((result) => [result.legalBasis, ...result.notes]),
    ];
    for (const text of texts) {
      expect(findWrongResidencePeriods(text), text).toEqual([]);
    }
  });
});
