/**
 * Circunstancias que reducen el plazo de residencia (art. 22 CC).
 * `none` significa que el usuario confirmó que no se da ninguna; `undefined`, que todavía no se preguntó.
 */
export type SpecialCircumstance =
  | 'born_in_spain' // 22.2.a
  | 'option_not_exercised' // 22.2.b
  | 'spanish_guardianship' // 22.2.c
  | 'married_to_spaniard' // 22.2.d
  | 'widow_of_spaniard' // 22.2.e
  | 'spanish_ancestry' // 22.2.f
  | 'sephardic_origin' // 22.1 (2 años)
  | 'none';

export const SPECIAL_CIRCUMSTANCES = [
  'born_in_spain',
  'option_not_exercised',
  'spanish_guardianship',
  'married_to_spaniard',
  'widow_of_spaniard',
  'spanish_ancestry',
  'sephardic_origin',
  'none',
] as const satisfies readonly SpecialCircumstance[];

export interface EligibilityInput {
  countryOrigin?: string;
  /** Fecha de inicio de la residencia legal (YYYY-MM-DD). El nombre se mantiene por compatibilidad. */
  arrivalDate?: string;
  residenceStatus?: string;
  specialCircumstance?: SpecialCircumstance;
  /** Inyectable para tests. Por defecto, la hora actual. */
  now?: Date;
}

export interface EligibilityResult {
  yearsRequired: number;
  yearsElapsed?: number;
  yearsRemaining?: number;
  isEligible?: boolean;
  /** YYYY-MM-DD: fecha a partir de la cual se cumple el plazo. */
  eligibleFrom?: string;
  specialCase: 'general' | 'iberoamerican' | 'sephardic' | 'refugee' | 'one_year';
  legalBasis: string;
  notes: string[];
  /** Pregunta fija que el agente debe hacer, tal cual, para completar el cálculo. */
  followUpQuestion?: string;
  /** Presente si el resultado puede estar mal y conviene que lo revise una persona. */
  reviewReason?: string;
}

const ONE_YEAR_BASIS: Record<Exclude<SpecialCircumstance, 'sephardic_origin' | 'none'>, string> = {
  born_in_spain: 'Art. 22.2.a CC — nacido/a en territorio español: 1 año',
  option_not_exercised:
    'Art. 22.2.b CC — quien no ejercitó oportunamente la facultad de optar: 1 año',
  spanish_guardianship:
    'Art. 22.2.c CC — sujeto/a legalmente a tutela, curatela con facultades de representación plena, guarda o acogimiento de un ciudadano o institución españoles durante dos años consecutivos: 1 año',
  married_to_spaniard:
    'Art. 22.2.d CC — un año casado/a con español/a, sin separación legal o de hecho: 1 año',
  widow_of_spaniard:
    'Art. 22.2.e CC — viudo/a de español/a, sin separación legal o de hecho al fallecer el cónyuge: 1 año',
  spanish_ancestry:
    'Art. 22.2.f CC — nacido/a fuera de España de padre, madre, abuelo o abuela originariamente españoles: 1 año',
};

/** Quita tildes y pasa a minúsculas para comparar textos libres. */
function normalize(value: string | undefined): string {
  return (value ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
}

const TWO_YEAR_COUNTRIES = new Set(
  [
    'argentina',
    'bolivia',
    'brasil',
    'brazil',
    'chile',
    'colombia',
    'costa rica',
    'cuba',
    'ecuador',
    'el salvador',
    'filipinas',
    'philippines',
    'guatemala',
    'guinea ecuatorial',
    'equatorial guinea',
    'honduras',
    'mexico',
    'nicaragua',
    'panama',
    'paraguay',
    'peru',
    'portugal',
    'republica dominicana',
    'dominican republic',
    'uruguay',
    'venezuela',
    'andorra',
    'puerto rico',
  ].map(normalize),
);

const REFUGEE_STATUSES = new Set(['refugiado', 'refugiada', 'refugee']);
const STATELESS_STATUSES = new Set(['apatrida', 'apatridia', 'stateless']);

/** Fragmentos que indican residencia irregular en el texto libre de `residenceStatus`. */
const IRREGULAR_MARKERS = [
  'irregular',
  'sin papeles',
  'sin autorizacion',
  'sin permiso',
  'sin documentos',
  'indocumentad',
  'ilegal',
];

/** Supuestos del 22.2 con requisitos que el cálculo no puede comprobar. */
const REVIEW_CIRCUMSTANCES = new Set<SpecialCircumstance>([
  'option_not_exercised',
  'spanish_guardianship',
  'spanish_ancestry',
]);

export const ABSENCES_NOTE =
  'Las ausencias prolongadas o no justificadas pueden romper la continuidad de la residencia. El Código Civil no fija un límite: se valora caso por caso.';

export const IRREGULAR_REVIEW_REASON =
  'La residencia irregular no computa para el plazo de la nacionalidad (art. 22.3 CC): el plazo empieza a contar desde que se tiene residencia legal. Una vía habitual para obtenerla es el arraigo (RD 1155/2024, art. 126): con carácter general exige dos años de permanencia continuada en España, y el arraigo familiar no exige un periodo mínimo de permanencia. Los requisitos de cada tipo de arraigo conviene revisarlos con un profesional.';

export const COMPLEX_CIRCUMSTANCE_REVIEW_REASON =
  'Este supuesto del art. 22.2 CC tiene requisitos que el cálculo no puede comprobar (plazos de la opción, guarda durante dos años seguidos u origen español de los ascendientes).';

export const FOLLOW_UP_QUESTION =
  'Antes de dar el plazo por definitivo: ¿se da en tu caso alguna de estas situaciones?\n' +
  '- Naciste en España.\n' +
  '- No ejerciste a tiempo el derecho de opción a la nacionalidad española.\n' +
  '- Estuviste dos años seguidos bajo tutela, curatela, guarda o acogimiento de un ciudadano o una institución españoles.\n' +
  '- Llevas al menos un año casado/a con un/a español/a, sin separación legal ni de hecho.\n' +
  '- Eres viudo/a de un/a español/a y no estabais separados.\n' +
  '- Naciste fuera de España y tu padre, madre, abuelo o abuela eran originariamente españoles.\n' +
  '- Eres de origen sefardí.\n' +
  'Si se da alguna de las seis primeras, el plazo es de 1 año (art. 22.2 CC). Si eres de origen sefardí, es de 2 años (art. 22.1 CC). Cuéntame cuál, con tus palabras.';

/** Fecha de hoy (YYYY-MM-DD) en Madrid: el plazo se cuenta en días españoles, no en UTC. */
export function todayInMadrid(now: Date): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Madrid',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

interface CalendarDate {
  year: number;
  month: number; // 1-12
  day: number;
}

/** Acepta YYYY-MM-DD (con hora opcional detrás) y rechaza fechas imposibles como el 30 de febrero. */
function parseDate(value: string): CalendarDate | undefined {
  const match = /^(\d{4})-(\d{2})-(\d{2})(?:$|T)/.exec(value.trim());
  if (!match) return undefined;
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const check = new Date(Date.UTC(year, month - 1, day));
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day
  ) {
    return undefined;
  }
  return { year, month, day };
}

function formatDate({ year, month, day }: CalendarDate): string {
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/** Suma años de calendario. El 29 de febrero pasa al 28 si el año destino no es bisiesto. */
function addYears(date: CalendarDate, years: number): CalendarDate {
  const year = date.year + years;
  const isLeap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
  const day = date.month === 2 && date.day === 29 && !isLeap ? 28 : date.day;
  return { year, month: date.month, day };
}

/** Años completos entre dos fechas de calendario. */
function fullYearsBetween(from: CalendarDate, to: CalendarDate): number {
  let years = to.year - from.year;
  if (to.month < from.month || (to.month === from.month && to.day < from.day)) years -= 1;
  return years;
}

export function computeEligibility(input: EligibilityInput): EligibilityResult {
  const country = normalize(input.countryOrigin);
  const status = normalize(input.residenceStatus);
  const circumstance = input.specialCircumstance;

  const notes: string[] = [
    'La residencia debe ser legal, continuada e inmediatamente anterior a la petición (Art. 22.3 CC).',
    'Se requiere buena conducta cívica y suficiente grado de integración en la sociedad española (Art. 22.4 CC).',
    ABSENCES_NOTE,
  ];

  // Gana el plazo más corto que corresponda.
  let yearsRequired: number;
  let specialCase: EligibilityResult['specialCase'];
  let legalBasis: string;

  if (circumstance && circumstance in ONE_YEAR_BASIS) {
    yearsRequired = 1;
    specialCase = 'one_year';
    legalBasis = ONE_YEAR_BASIS[circumstance as keyof typeof ONE_YEAR_BASIS];
    notes.push(
      'Los requisitos de la circunstancia (por ejemplo, el año de matrimonio sin separación) los declara el usuario y no se comprueban.',
    );
  } else if (circumstance === 'sephardic_origin') {
    yearsRequired = 2;
    specialCase = 'sephardic';
    legalBasis = 'Art. 22.1 CC — sefardíes: 2 años';
  } else if (country && TWO_YEAR_COUNTRIES.has(country)) {
    yearsRequired = 2;
    specialCase = 'iberoamerican';
    legalBasis =
      'Art. 22.1 CC — nacionales de origen de países iberoamericanos, Andorra, Filipinas, Guinea Ecuatorial o Portugal: 2 años';
  } else if (REFUGEE_STATUSES.has(status)) {
    yearsRequired = 5;
    specialCase = 'refugee';
    legalBasis = 'Art. 22.1 CC — personas con la condición de refugiado reconocida: 5 años';
  } else {
    yearsRequired = 10;
    specialCase = 'general';
    legalBasis =
      'Art. 22.1 del Código Civil — residencia legal continuada: 10 años (regla general)';
  }

  if (STATELESS_STATUSES.has(status)) {
    notes.push(
      'La condición de apátrida no reduce el plazo: el art. 22.1 CC solo reduce a 5 años el de los refugiados.',
    );
  }

  let yearsElapsed: number | undefined;
  let yearsRemaining: number | undefined;
  let isEligible: boolean | undefined;
  let eligibleFrom: string | undefined;
  let followUpQuestion: string | undefined;
  let reviewReason: string | undefined;

  const isIrregular = IRREGULAR_MARKERS.some((marker) => status.includes(marker));

  if (isIrregular) {
    // No se sabe cuántos años de residencia legal hay: mostrar los años desde la llegada engañaría.
    reviewReason = IRREGULAR_REVIEW_REASON;
    notes.push(IRREGULAR_REVIEW_REASON);
  } else if (input.arrivalDate) {
    const start = parseDate(input.arrivalDate);
    const today = parseDate(todayInMadrid(input.now ?? new Date()))!;
    const isFuture = start !== undefined && formatDate(start) > formatDate(today);

    if (!start || isFuture) {
      notes.push(
        'La fecha indicada no es válida o es posterior a hoy, así que no se puede calcular el plazo.',
      );
    } else {
      eligibleFrom = formatDate(addYears(start, yearsRequired));
      isEligible = formatDate(today) >= eligibleFrom;
      // Si se cumple, quedan 0 aunque falte un día para el año completo (29 de febrero → 28).
      yearsElapsed = Math.max(fullYearsBetween(start, today), isEligible ? yearsRequired : 0);
      yearsRemaining = isEligible ? 0 : Math.max(1, yearsRequired - yearsElapsed);

      // Con 1 año o más, un supuesto del 22.2 que no se conoce podría cambiar el "no".
      if (!isEligible && yearsElapsed >= 1 && circumstance === undefined) {
        followUpQuestion = FOLLOW_UP_QUESTION;
      }
    }
  }

  if (!reviewReason && circumstance && REVIEW_CIRCUMSTANCES.has(circumstance)) {
    reviewReason = COMPLEX_CIRCUMSTANCE_REVIEW_REASON;
  }

  return {
    yearsRequired,
    yearsElapsed,
    yearsRemaining,
    isEligible,
    eligibleFrom,
    specialCase,
    legalBasis,
    notes,
    ...(followUpQuestion && { followUpQuestion }),
    ...(reviewReason && { reviewReason }),
  };
}
