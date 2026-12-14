/**
 * Plazos de residencia del art. 22 CC por grupo de personas (SPEC 08).
 *
 * El validador LLM (Haiku 4.5) aceptaba "si eres brasileño, necesitas 5 años": el número
 * está en el art. 22.1, pero es el de los refugiados. Este control, determinista y sin LLM,
 * rechaza una frase que habla de un solo grupo y le da un plazo que no es el suyo.
 *
 * Es conservador a propósito: si la frase nombra varios grupos, o el número es tiempo ya
 * vivido o que falta ("llevas 4 años"), no juzga. Lo demás lo sigue revisando el validador LLM.
 *
 * SPEC 10: también rechaza un plazo general distinto de 10 años ("5 años en el caso general"),
 * que el agente de normativa dice de memoria aunque el corpus cita el art. 22.1 bien.
 */
interface PeriodGroup {
  name: string;
  /** Se prueba contra el texto en minúsculas y sin tildes. */
  pattern: RegExp;
  allowedYears: readonly number[];
  basis: string;
}

const GROUPS: readonly PeriodGroup[] = [
  {
    name: 'iberoamericanos, Andorra, Filipinas, Guinea Ecuatorial, Portugal y sefardíes',
    pattern:
      /\b(iberoamerican|brasil|argentin|colombi|venezol|peru|mexic|chile|ecuador|ecuatorian|bolivi|uruguay|paraguay|cuba|dominican|hondur|salvador|guatemal|nicaragu|costa ?ric|panam|puerto ?ric|portug|andorr|filipin|guinea ecuatorial|ecuatoguine|sefard)/,
    allowedYears: [2],
    basis: 'art. 22.1 CC: 2 años',
  },
  {
    name: 'refugiados',
    pattern: /\brefugiad/,
    allowedYears: [5],
    basis: 'art. 22.1 CC: 5 años',
  },
  {
    name: 'nacidos en España',
    pattern: /\bnac(id\S*|iste|io|i) en (el )?(territorio )?espan/,
    allowedYears: [1],
    basis: 'art. 22.2.a CC: 1 año',
  },
  {
    // La guarda exige dos años seguidos; el plazo de residencia es de uno.
    name: 'personas bajo tutela, curatela, guarda o acogimiento',
    pattern: /\b(tutela|curatela|guarda|acogimiento)\b/,
    allowedYears: [1, 2],
    basis: 'art. 22.2.c CC: 1 año (tras dos años de guarda)',
  },
  {
    name: 'cónyuges y viudos de españoles',
    pattern: /\b(casad|conyuge|matrimonio|viud)/,
    allowedYears: [1],
    basis: 'art. 22.2.d-e CC: 1 año',
  },
  {
    name: 'nacidos fuera de España de padres o abuelos españoles',
    pattern: /\bnac(id\S*|iste|io|i) fuera de espan/,
    allowedYears: [1],
    basis: 'art. 22.2.f CC: 1 año',
  },
];

const NUMBER_WORDS: Record<string, number> = {
  un: 1,
  uno: 1,
  una: 1,
  dos: 2,
  tres: 3,
  cuatro: 4,
  cinco: 5,
  seis: 6,
  siete: 7,
  ocho: 8,
  nueve: 9,
  diez: 10,
};

const YEARS = /\b(\d{1,2}|un|uno|una|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez)\s+anos?\b/g;

/** Tiempo vivido, que falta o una edad: no es el plazo que exige la ley. */
const NOT_A_REQUIREMENT =
  /(\bllev\w*|\bfalt\w*|\bhace|\btranscurrid\w*|\bmenor\w* de|\bmayor\w* de)(\s+\S+){0,3}\s*$/;

function normalize(text: string): string {
  return text.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
}

/** Parte en frases sin cortar en "art. 22" ni en números como "22.1". */
function sentences(text: string): string[] {
  return text.split(/\n+|(?<!\b[Aa]rts?)[.!?;]\s+(?=[A-ZÁÉÍÓÚÑ¿¡(])/);
}

export interface WrongResidencePeriod {
  /** Grupo del art. 22, o "plazo general". */
  subject: string;
  /** Años que dijo la respuesta. */
  said: number[];
  /** Plazo verificado, con su artículo: va al motivo del rechazo y al texto del reintento. */
  correct: string;
}

const GENERAL_PERIOD = { subject: 'plazo general', correct: 'art. 22.1 CC: 10 años' } as const;

/**
 * "General" en frases que no hablan del plazo de la nacionalidad: el arraigo ("con carácter
 * general… dos años"), lo que tarda la resolución, la vigencia de un documento o un organismo.
 */
const NOT_NATIONALITY_PERIOD =
  /\b(arraigo|permanen\w*|autorizacion\w*|resol\w*|tramit\w*|tard\w*|caduc\w*|vigen\w*|validez|(direccion|secretaria|fiscal\w*|registro) general)/;

/** Un número de años cuenta como el plazo general si está a menos de esta distancia. */
const GENERAL_WINDOW = 60;

interface YearMention {
  value: number;
  start: number;
  end: number;
}

function requiredYears(normalized: string): YearMention[] {
  const found: YearMention[] = [];
  for (const match of normalized.matchAll(YEARS)) {
    if (NOT_A_REQUIREMENT.test(normalized.slice(0, match.index))) continue;
    const value = NUMBER_WORDS[match[1]!] ?? Number(match[1]);
    if (value >= 1 && value <= 10) {
      found.push({ value, start: match.index, end: match.index + match[0].length });
    }
  }
  return found;
}

/** Plazo de un grupo del art. 22 que no es el suyo ("brasileño, 5 años"). */
function wrongGroupPeriod(normalized: string, years: YearMention[]): WrongResidencePeriod | null {
  const groups = GROUPS.filter((group) => group.pattern.test(normalized));
  if (groups.length !== 1) return null;
  const group = groups[0]!;

  const required = years
    .filter(({ start }) => {
      // "frente a la regla general de 10 años": el plazo general citado como comparación.
      const around = normalized.slice(Math.max(0, start - 20), start + 30);
      return !/\bgeneral/.test(around);
    })
    .map(({ value }) => value);
  if (required.length === 0) return null;
  if (required.some((value) => group.allowedYears.includes(value))) return null;
  return { subject: group.name, said: required, correct: group.basis };
}

/**
 * Plazo general distinto de 10 años. Para cada "general" se toma el número de años más
 * cercano, sin cruzar una coma: en "5 años en general, 2 años si…" es el 5; en "2 años (en
 * lugar de los 10 años de la regla general)", el 10. Si es el plazo de un grupo nombrado en
 * la frase ("el refugiado reduce el plazo general a 5 años"), no se juzga.
 */
function wrongGeneralPeriod(normalized: string, years: YearMention[]): WrongResidencePeriod | null {
  if (NOT_NATIONALITY_PERIOD.test(normalized)) return null;
  const groupYears = GROUPS.filter((group) => group.pattern.test(normalized)).flatMap(
    (group) => group.allowedYears,
  );

  const said: number[] = [];
  for (const general of normalized.matchAll(/\bgeneral\b/g)) {
    const generalStart = general.index;
    const generalEnd = generalStart + general[0].length;
    let nearest: { value: number; distance: number } | null = null;
    for (const year of years) {
      const between =
        year.start >= generalEnd
          ? normalized.slice(generalEnd, year.start)
          : normalized.slice(year.end, generalStart);
      if (between.includes(',') || between.length > GENERAL_WINDOW) continue;
      // Empate: gana el número de antes ("10 años general, 5 años…").
      if (nearest === null || between.length < nearest.distance) {
        nearest = { value: year.value, distance: between.length };
      }
    }
    if (nearest === null || nearest.value === 10) continue;
    if (groupYears.includes(nearest.value)) continue;
    said.push(nearest.value);
  }
  return said.length > 0 ? { ...GENERAL_PERIOD, said } : null;
}

/**
 * Plazos de residencia equivocados: el de un grupo del art. 22 que no es el suyo, o un plazo
 * general distinto de 10 años.
 */
export function findWrongResidencePeriods(text: string): WrongResidencePeriod[] {
  const found: WrongResidencePeriod[] = [];
  for (const sentence of sentences(text)) {
    const normalized = normalize(sentence);
    const years = requiredYears(normalized);
    if (years.length === 0) continue;
    for (const wrong of [
      wrongGroupPeriod(normalized, years),
      wrongGeneralPeriod(normalized, years),
    ]) {
      if (wrong) found.push(wrong);
    }
  }
  return found;
}

/** Motivo del rechazo, p. ej. "plazo general: 5 años (art. 22.1 CC: 10 años)". */
export function describeWrongPeriod(wrong: WrongResidencePeriod): string {
  return `${wrong.subject}: ${wrong.said.join(', ')} años (${wrong.correct})`;
}
