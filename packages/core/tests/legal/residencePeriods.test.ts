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
    expect(found!.subject).toMatch(/iberoamerican/);
    expect(found!.said).toEqual([5]);
    expect(found!.correct).toMatch(/2 años/);
  });

  describe('plazo general (SPEC 10)', () => {
    it.each([
      // Respuestas reales del eval del SPEC 09 (2026-12-13).
      'Se requieren 5 años en el caso general.',
      'El plazo depende de tu situación: 5 años en general, 2 años si tienes vínculos especiales, 1 año si eres cónyuge de español/a.',
      'Si estás en pareja de hecho con un español/a debes cumplir el plazo general de 5 años de residencia.',
      'Puedes solicitar la nacionalidad española por residencia con **un año de residencia legal** en lugar de los 5 años que se requieren en el caso general.',
      'Si estás en pareja de hecho con un español/a: debes cumplir el plazo general de **5 años de residencia** (o 10 años si tienes antecedentes penales).',
      'La regla general es de cinco años de residencia legal.',
    ])('detecta un plazo general que no son 10 años: %j', (text) => {
      const found = findWrongResidencePeriods(text);
      expect(found).toHaveLength(1);
      expect(found[0]!.subject).toBe('plazo general');
      expect(found[0]!.said).toEqual([5]);
      expect(found[0]!.correct).toMatch(/10 años/);
    });

    it.each([
      // Comparaciones correctas (respuestas reales del eval).
      'Como nacional de Ecuador, un país iberoamericano, el plazo de residencia legal exigido es de **2 años** (y no los 10 años de la regla general), conforme al **Art. 22.1 CC**.',
      'Los hijos solo necesitan **1 año de residencia legal** en España (en lugar de los 10 años de la regla general) para solicitar la nacionalidad por residencia.',
      'Esto es significativamente más corto que el plazo general de 10 años que se aplica a otros ciudadanos extranjeros.',
      '- **Plazo general**: 10 años de residencia legal',
      'Confirma si el tiempo con tu tarjeta de estudiante computa para los plazos de residencia (10 años en general, 5 años si eres refugiado, o 2 años si eres de un país iberoamericano).',
      'Según el **Art. 22.1 del Código Civil**, el plazo general es de 10 años, pero se reduce a **2 años para los nacionales de origen de países iberoamericanos**.',
      // El número es el del grupo nombrado, no el general.
      '¡Gracias por compartir tu situación! La condición de refugiado reconocido reduce el plazo general de residencia a **5 años** (art. 22.1 CC).',
      // Arraigo: "con carácter general" son 2 años de permanencia, no la nacionalidad.
      'Con carácter general se exige haber permanecido de forma continuada en España durante **dos años**.',
      // "General" sin plazo.
      '## Regla general: renuncia a la nacionalidad anterior',
      // La coma separa "en general" del número.
      'En general, los iberoamericanos necesitan 2 años de residencia legal.',
      // Tiempo ya vivido, no el plazo.
      'Por la regla general, llevas 5 años y te faltan 5 más.',
      // Lo que tarda la resolución o un organismo, no el plazo de residencia.
      'Con carácter general, el plazo para resolver la solicitud es de un año.',
      'La Dirección General de Seguridad Jurídica y Fe Pública suele tardar unos 2 años en resolver.',
    ])('no marca comparaciones correctas ni otros usos de "general": %j', (text) => {
      expect(findWrongResidencePeriods(text)).toEqual([]);
    });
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
