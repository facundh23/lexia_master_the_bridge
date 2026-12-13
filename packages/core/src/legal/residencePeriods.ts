/**
 * Plazos de residencia del art. 22 CC por grupo de personas (SPEC 08).
 *
 * El validador LLM (Haiku 4.5) aceptaba "si eres brasileño, necesitas 5 años": el número
 * está en el art. 22.1, pero es el de los refugiados. Este control, determinista y sin LLM,
 * rechaza una frase que habla de un solo grupo y le da un plazo que no es el suyo.
 *
 * Es conservador a propósito: si la frase nombra varios grupos, o el número es tiempo ya
 * vivido o que falta ("llevas 4 años"), no juzga. Lo demás lo sigue revisando el validador LLM.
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

/** Plazos atribuidos a un grupo que no son los suyos, p. ej. "iberoamericanos…: 5 años (art. 22.1 CC: 2 años)". */
export function findWrongResidencePeriods(text: string): string[] {
  const found: string[] = [];
  for (const sentence of sentences(text)) {
    const normalized = normalize(sentence);
    const groups = GROUPS.filter((group) => group.pattern.test(normalized));
    if (groups.length !== 1) continue;
    const group = groups[0]!;

    const required: number[] = [];
    for (const match of normalized.matchAll(YEARS)) {
      const before = normalized.slice(0, match.index);
      if (NOT_A_REQUIREMENT.test(before)) continue;
      // "frente a la regla general de 10 años": el plazo general citado como comparación.
      const around = before.slice(-20) + normalized.slice(match.index, match.index + 30);
      if (/\bgeneral/.test(around)) continue;
      const value = NUMBER_WORDS[match[1]!] ?? Number(match[1]);
      if (value >= 1 && value <= 10) required.push(value);
    }
    if (required.length === 0) continue;
    if (required.some((years) => group.allowedYears.includes(years))) continue;

    found.push(`${group.name}: ${required.join(', ')} años (${group.basis})`);
  }
  return found;
}
