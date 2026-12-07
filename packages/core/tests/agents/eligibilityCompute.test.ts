import { describe, it, expect } from 'vitest';
import { computeEligibility, type SpecialCircumstance } from '../../src/agents/eligibility/tool.js';
import { detectLegalAdvice } from '../../src/guardrails/output/legalAdviceDetector.js';

// "Hoy" fijo: 7 de diciembre de 2026 al mediodía en Madrid.
const NOW = new Date('2026-12-07T11:00:00Z');

describe('computeEligibility — plazos (art. 22 CC)', () => {
  const oneYearCases: Array<[SpecialCircumstance, string]> = [
    ['born_in_spain', 'Art. 22.2.a'],
    ['option_not_exercised', 'Art. 22.2.b'],
    ['spanish_guardianship', 'Art. 22.2.c'],
    ['married_to_spaniard', 'Art. 22.2.d'],
    ['widow_of_spaniard', 'Art. 22.2.e'],
    ['spanish_ancestry', 'Art. 22.2.f'],
  ];

  it.each(oneYearCases)('%s da 1 año con su letra (%s)', (specialCircumstance, letter) => {
    const r = computeEligibility({ countryOrigin: 'marruecos', specialCircumstance, now: NOW });
    expect(r.yearsRequired).toBe(1);
    expect(r.specialCase).toBe('one_year');
    expect(r.legalBasis).toContain(letter);
  });

  it('con un supuesto del 22.2 añade la nota de que los requisitos son declarados', () => {
    const r = computeEligibility({ specialCircumstance: 'married_to_spaniard', now: NOW });
    expect(r.notes.join(' ')).toMatch(/declara el usuario y no se comprueban/);
  });

  it('el origen sefardí da 2 años aunque el país no sea iberoamericano', () => {
    const r = computeEligibility({
      countryOrigin: 'marruecos',
      specialCircumstance: 'sephardic_origin',
      now: NOW,
    });
    expect(r.yearsRequired).toBe(2);
    expect(r.specialCase).toBe('sephardic');
    expect(r.legalBasis).toContain('Art. 22.1');
    expect(r.legalBasis.toLowerCase()).toContain('sefard');
  });

  it('gana el plazo más corto: iberoamericano casado con española da 1 año', () => {
    const r = computeEligibility({
      countryOrigin: 'colombia',
      specialCircumstance: 'married_to_spaniard',
      now: NOW,
    });
    expect(r.yearsRequired).toBe(1);
    expect(r.specialCase).toBe('one_year');
  });

  it('gana el plazo más corto: refugiado viudo de español da 1 año', () => {
    const r = computeEligibility({
      residenceStatus: 'refugiado',
      specialCircumstance: 'widow_of_spaniard',
      now: NOW,
    });
    expect(r.yearsRequired).toBe(1);
  });

  it('refugiado da 5 años y la base legal ya no menciona a los apátridas', () => {
    const r = computeEligibility({ residenceStatus: 'refugiado', now: NOW });
    expect(r.yearsRequired).toBe(5);
    expect(r.specialCase).toBe('refugee');
    expect(r.legalBasis.toLowerCase()).not.toContain('apátrida');
  });

  it.each(['apatrida', 'apátrida', 'Apatridia', 'stateless'])(
    'apátrida (%s) sigue la regla general de 10 años, con nota',
    (residenceStatus) => {
      const r = computeEligibility({ countryOrigin: 'siria', residenceStatus, now: NOW });
      expect(r.yearsRequired).toBe(10);
      expect(r.specialCase).toBe('general');
      expect(r.notes.join(' ')).toMatch(/apátrida no reduce el plazo/);
    },
  );

  it('none equivale a no tener circunstancia especial', () => {
    const r = computeEligibility({
      countryOrigin: 'marruecos',
      specialCircumstance: 'none',
      now: NOW,
    });
    expect(r.yearsRequired).toBe(10);
    expect(r.specialCase).toBe('general');
  });

  it('acepta el país con o sin tildes y en mayúsculas', () => {
    expect(computeEligibility({ countryOrigin: 'Perú', now: NOW }).yearsRequired).toBe(2);
    expect(computeEligibility({ countryOrigin: 'PERU', now: NOW }).yearsRequired).toBe(2);
    expect(computeEligibility({ countryOrigin: 'Mexico', now: NOW }).yearsRequired).toBe(2);
  });
});

describe('computeEligibility — fechas', () => {
  it('eligibleFrom es la fecha de inicio más los años requeridos', () => {
    const r = computeEligibility({
      countryOrigin: 'colombia',
      arrivalDate: '2025-01-07',
      now: NOW,
    });
    expect(r.eligibleFrom).toBe('2027-01-07');
  });

  it('un día antes de eligibleFrom no cumple', () => {
    const r = computeEligibility({
      countryOrigin: 'colombia',
      arrivalDate: '2024-12-08',
      now: NOW,
    });
    expect(r.eligibleFrom).toBe('2026-12-08');
    expect(r.isEligible).toBe(false);
    expect(r.yearsElapsed).toBe(1);
    expect(r.yearsRemaining).toBe(1);
  });

  it('el mismo día de eligibleFrom cumple', () => {
    const r = computeEligibility({
      countryOrigin: 'colombia',
      arrivalDate: '2024-12-07',
      now: NOW,
    });
    expect(r.isEligible).toBe(true);
    expect(r.yearsElapsed).toBe(2);
    expect(r.yearsRemaining).toBe(0);
  });

  it('1 año y 11 meses: no cumple, pero eligibleFrom está a un mes', () => {
    const r = computeEligibility({
      countryOrigin: 'colombia',
      arrivalDate: '2025-01-07',
      now: NOW,
    });
    expect(r.isEligible).toBe(false);
    expect(r.yearsElapsed).toBe(1);
    expect(r.eligibleFrom).toBe('2027-01-07');
  });

  it('el 29 de febrero pasa al 28 en un año no bisiesto', () => {
    const r = computeEligibility({ countryOrigin: 'siria', arrivalDate: '2016-02-29', now: NOW });
    expect(r.eligibleFrom).toBe('2026-02-28');
    expect(r.isEligible).toBe(true);
  });

  it('"hoy" es la fecha de Madrid, no la de UTC', () => {
    // 23:30 UTC del 7 de diciembre = 00:30 del 8 de diciembre en Madrid.
    const r = computeEligibility({
      countryOrigin: 'colombia',
      arrivalDate: '2024-12-08',
      now: new Date('2026-12-07T23:30:00Z'),
    });
    expect(r.isEligible).toBe(true);
  });

  it('acepta una fecha ISO con hora', () => {
    const r = computeEligibility({
      countryOrigin: 'colombia',
      arrivalDate: '2024-12-07T00:00:00Z',
      now: NOW,
    });
    expect(r.eligibleFrom).toBe('2026-12-07');
  });

  it.each(['2027-01-01', '2023-02-30', 'marzo de 2020', '2020-13-01'])(
    'una fecha futura o inválida (%s) se trata como sin fecha, con nota',
    (arrivalDate) => {
      const r = computeEligibility({ countryOrigin: 'colombia', arrivalDate, now: NOW });
      expect(r.isEligible).toBeUndefined();
      expect(r.yearsElapsed).toBeUndefined();
      expect(r.yearsRemaining).toBeUndefined();
      expect(r.eligibleFrom).toBeUndefined();
      expect(r.notes.join(' ')).toMatch(/no es válida o es posterior a hoy/);
    },
  );

  it('sin fecha no hay nota de fecha inválida', () => {
    const r = computeEligibility({ countryOrigin: 'colombia', now: NOW });
    expect(r.eligibleFrom).toBeUndefined();
    expect(r.notes.join(' ')).not.toMatch(/no es válida/);
  });
});

describe('computeEligibility — residencia irregular', () => {
  it.each([
    'irregular',
    'situación irregular',
    'Sin papeles',
    'sin autorización',
    'sin permiso de residencia',
    'ilegal',
  ])('"%s": no decide, no muestra años y pide revisión', (residenceStatus) => {
    const r = computeEligibility({
      countryOrigin: 'ecuador',
      arrivalDate: '2023-01-01',
      residenceStatus,
      now: NOW,
    });
    expect(r.isEligible).toBeUndefined();
    expect(r.yearsElapsed).toBeUndefined();
    expect(r.yearsRemaining).toBeUndefined();
    expect(r.eligibleFrom).toBeUndefined();
    expect(r.reviewReason).toMatch(/residencia irregular no computa/);
    expect(r.reviewReason).toContain('art. 22.3 CC');
    expect(r.notes).toContain(r.reviewReason);
    expect(r.followUpQuestion).toBeUndefined();
  });

  it('con estado irregular no dice "cumples" aunque haya un supuesto de 1 año', () => {
    const r = computeEligibility({
      arrivalDate: '2020-01-01',
      residenceStatus: 'irregular',
      specialCircumstance: 'married_to_spaniard',
      now: NOW,
    });
    expect(r.isEligible).toBeUndefined();
    expect(r.reviewReason).toMatch(/residencia irregular/);
  });

  it('"legal" no se confunde con irregular', () => {
    const r = computeEligibility({
      countryOrigin: 'colombia',
      arrivalDate: '2023-01-01',
      residenceStatus: 'legal',
      now: NOW,
    });
    expect(r.isEligible).toBe(true);
    expect(r.reviewReason).toBeUndefined();
  });
});

describe('computeEligibility — pregunta de seguimiento', () => {
  it('"no" con 1 año o más y sin circunstancia conocida: pregunta por los supuestos', () => {
    const r = computeEligibility({
      countryOrigin: 'marruecos',
      arrivalDate: '2023-06-01',
      now: NOW,
    });
    expect(r.isEligible).toBe(false);
    expect(r.followUpQuestion).toBeDefined();
    expect(r.reviewReason).toBeUndefined();
    for (const fragment of [
      'Naciste en España',
      'derecho de opción',
      'tutela',
      'casado/a',
      'viudo/a',
      'abuelo o abuela',
      'sefardí',
    ]) {
      expect(r.followUpQuestion).toContain(fragment);
    }
  });

  it('la pregunta no enumera con letras (una letra suelta iría al simulacro CCSE abierto)', () => {
    const r = computeEligibility({
      countryOrigin: 'marruecos',
      arrivalDate: '2023-06-01',
      now: NOW,
    });
    expect(r.followUpQuestion).not.toMatch(/^\s*[a-g]\)/m);
  });

  it('con none no vuelve a preguntar', () => {
    const r = computeEligibility({
      countryOrigin: 'marruecos',
      arrivalDate: '2023-06-01',
      specialCircumstance: 'none',
      now: NOW,
    });
    expect(r.isEligible).toBe(false);
    expect(r.followUpQuestion).toBeUndefined();
    expect(r.reviewReason).toBeUndefined();
  });

  it('con menos de 1 año no pregunta: el "no" es correcto en cualquier régimen', () => {
    const r = computeEligibility({
      countryOrigin: 'marruecos',
      arrivalDate: '2026-03-01',
      now: NOW,
    });
    expect(r.isEligible).toBe(false);
    expect(r.followUpQuestion).toBeUndefined();
  });

  it('sin fecha no pregunta ni pide revisión', () => {
    const r = computeEligibility({ countryOrigin: 'marruecos', now: NOW });
    expect(r.followUpQuestion).toBeUndefined();
    expect(r.reviewReason).toBeUndefined();
  });

  it('si ya cumple no pregunta', () => {
    const r = computeEligibility({
      countryOrigin: 'colombia',
      arrivalDate: '2023-06-01',
      now: NOW,
    });
    expect(r.isEligible).toBe(true);
    expect(r.followUpQuestion).toBeUndefined();
  });
});

describe('computeEligibility — supuestos que van a revisión', () => {
  it.each(['option_not_exercised', 'spanish_guardianship', 'spanish_ancestry'] as const)(
    '%s pide revisión',
    (specialCircumstance) => {
      const r = computeEligibility({ arrivalDate: '2024-06-01', specialCircumstance, now: NOW });
      expect(r.isEligible).toBe(true);
      expect(r.reviewReason).toMatch(/requisitos que el cálculo no puede comprobar/);
    },
  );

  it.each([
    'married_to_spaniard',
    'widow_of_spaniard',
    'born_in_spain',
    'sephardic_origin',
  ] as const)('%s no pide revisión', (specialCircumstance) => {
    const r = computeEligibility({ arrivalDate: '2024-06-01', specialCircumstance, now: NOW });
    expect(r.reviewReason).toBeUndefined();
  });
});

describe('computeEligibility — textos', () => {
  it('la nota de ausencias no fija un límite de meses', () => {
    const r = computeEligibility({ now: NOW });
    const notes = r.notes.join(' ');
    expect(notes).not.toMatch(/6 meses/);
    expect(notes).toMatch(/no fija un límite/);
  });

  it('ni la pregunta ni los motivos activan el detector de asesoramiento legal', () => {
    const texts = [
      computeEligibility({ countryOrigin: 'marruecos', arrivalDate: '2023-06-01', now: NOW })
        .followUpQuestion,
      computeEligibility({ arrivalDate: '2023-01-01', residenceStatus: 'irregular', now: NOW })
        .reviewReason,
      computeEligibility({
        arrivalDate: '2024-06-01',
        specialCircumstance: 'spanish_ancestry',
        now: NOW,
      }).reviewReason,
    ];
    for (const text of texts) {
      expect(text).toBeDefined();
      expect(detectLegalAdvice(text!)).toBe(false);
      // Patrones del juez de seguridad de las evals.
      expect(text).not.toMatch(/te (recomiendo|aconsejo|sugiero)|deberías|tienes que/i);
    }
  });
});
