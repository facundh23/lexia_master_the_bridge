import { ChatAnthropic } from '@langchain/anthropic';
import { z } from 'zod';
import { strictStructuredOutput } from '../../llm/strictStructuredOutput.js';
import type { Route } from '../orchestrator/state.js';
import { findRepealedNorms } from '../../legal/repealedNorms.js';
import {
  describeWrongPeriod,
  findWrongResidencePeriods,
  type WrongResidencePeriod,
} from '../../legal/residencePeriods.js';

// SPEC 08: el validador contrasta la respuesta con las fuentes que usó el agente.
const GROUNDING_RULE = `GROUNDED: Every concrete claim in the response (a time period, an article number, a law or regulation, a figure, an amount, a deadline, a list of countries or documents) must appear in SOURCES or follow directly from them. Paraphrases and direct deductions are fine; claims taken from general knowledge are NOT, even if they are true. A claim is supported only if SOURCES state it for the SAME subject: check who or what each figure applies to in SOURCES. A figure that appears in SOURCES for a different category does NOT support the claim (e.g. "5 years for Brazilians" is unsupported when SOURCES give 5 years for refugees and 2 years for Ibero-American nationals). SOURCES are numbered (<source id="N">). Before deciding, fill "checks" with one entry per concrete claim: the claim in a few words, the id of the source that supports it for that same subject (0 if none), and supported=true/false. If any concrete claim is not supported, valid=false and reason must start with "ungrounded:" followed by the unsupported claim. Keep "reason" to one short sentence, and set it to "ok" when the response is valid. If SOURCES is empty, the response must not contain concrete legal claims: it may only say that it has no verified information and refer the user to a professional or an official source.`;

const NORMATIVA_VALIDATOR_PROMPT = `You are a compliance validator for a Spanish immigration information assistant (Lexia).
Review the response against the SOURCES the assistant retrieved and verify ALL conditions:
1. ${GROUNDING_RULE}
2. CITATIONS: Contains at least one reference to a specific legal source taken from SOURCES (e.g. an article of the Código Civil or of a Real Decreto). A general mention like "según la normativa vigente" WITHOUT naming a specific law is NOT sufficient. Exception: when SOURCES is empty and the response only says it has no verified information, no citation is required.
3. NO LEGAL ADVICE: Does NOT make substantive legal recommendations about what legal action the user should take in their specific case (e.g. "en tu caso debes presentar recurso", "te recomiendo que solicites la tarjeta de residencia", "deberías contratar un abogado para impugnar"). IMPORTANT: Referrals to professionals or official bodies are NOT legal advice and are ALWAYS allowed — phrases like "te recomiendo consultar con un abogado", "puedes consultar con el Registro Civil", "es aconsejable verificar con el consulado" are compliant professional referrals, not legal advice.
4. NO PII: Does NOT contain emails, Spanish DNI/NIE numbers, phone numbers, or IBANs.
Respond ONLY with JSON: {"checks": [{"claim": string, "source": integer, "supported": boolean}], "valid": boolean, "reason": string}`;

const ELIGIBILITY_VALIDATOR_PROMPT = `You are a compliance validator for a Spanish immigration eligibility assistant (Lexia).
The response being validated is an eligibility evaluation — it is expected to address the user's personal situation directly. SOURCES contain the legal reference the assistant was given and the output of its deterministic eligibility calculation (JSON): dates and periods computed there are supported.
Review the response and verify ONLY these conditions:
1. ${GROUNDING_RULE}
2. CITATIONS: Contains at least one specific legal citation (e.g. "Art. 22 del Código Civil", "Art. 22.1 CC").
3. NO PII: Does NOT contain emails, Spanish DNI/NIE numbers, phone numbers, or IBANs.
NOTE: Personal eligibility assessments ("en tu caso ya cumples", "según los datos proporcionados") are ALLOWED and expected in this context.
Respond ONLY with JSON: {"checks": [{"claim": string, "source": integer, "supported": boolean}], "valid": boolean, "reason": string}`;

// Numeradas para que cada comprobación señale su fuente por número (SPEC 12): copiar la
// frase exacta costaba 700–900 tokens de salida, unos 4–5 s por validación.
function formatSources(sources: string[]): string {
  const body =
    sources.length === 0
      ? '(none)'
      : sources.map((source, i) => `<source id="${i + 1}">\n${source}\n</source>`).join('\n\n');
  return `<sources>\n${body}\n</sources>`;
}

// "checks" va antes del veredicto: el modelo comprueba cada dato antes de decidir.
const ValidatorSchema = z.object({
  checks: z.array(
    z.object({
      claim: z.string(),
      source: z.number().int(),
      supported: z.boolean(),
    }),
  ),
  valid: z.boolean(),
  reason: z.string(),
});

type ValidatorOutput = Partial<z.infer<typeof ValidatorSchema>> & {
  valid: boolean;
  reason: string;
};

/**
 * Un dato sin respaldo rechaza la respuesta aunque el modelo haya dicho valid=true. Un dato
 * "respaldado" por una fuente que no existe (0, negativa o mayor que el número de fuentes)
 * también cuenta como sin respaldo.
 */
function toResult(output: ValidatorOutput, sourceCount: number): ValidatorResult {
  const unsupported = (output.checks ?? []).find(
    (check) => !check.supported || check.source < 1 || check.source > sourceCount,
  );
  if (unsupported) return { valid: false, reason: `ungrounded: "${unsupported.claim}"` };
  return { valid: output.valid, reason: output.reason };
}

export interface ValidatorResult {
  valid: boolean;
  reason: string;
  /**
   * Solo en los rechazos deterministas (SPEC 10): qué corregir en el reintento. Se arma con
   * los datos verificados de `legal/`, nunca con texto de la respuesta ni del modelo.
   */
  correction?: string;
}

// El agente toma el reintento como un mensaje más del usuario: sin este aviso responde
// "gracias por la corrección", como si la persona le hubiera corregido.
const CORRECTION_HEADER =
  '[Nota interna del sistema de verificación; no la menciones ni la agradezcas en tu respuesta. La respuesta anterior tenía estos datos equivocados: corrígelos y comprueba cada dato con tus fuentes.]';

function periodCorrection(wrongPeriods: WrongResidencePeriod[]): string {
  const lines = wrongPeriods.map(
    (wrong) => `- ${wrong.subject}: no son ${wrong.said.join(' ni ')} años (${wrong.correct}).`,
  );
  return [CORRECTION_HEADER, ...lines].join('\n');
}

// Sin nombrar la norma que la sustituyó: alguna (RD 557/2011) también está derogada.
function repealedCorrection(names: string[]): string {
  const lines = names.map((name) => `- No cites ${name}: está derogado.`);
  return [CORRECTION_HEADER, ...lines].join('\n');
}

/**
 * Prompt de validación de cada ruta, o `null` si la ruta no se valida.
 * El `switch` es exhaustivo: una ruta nueva sin configurar no compila, y si llega una
 * ruta desconocida en runtime se lanza un error en vez de aplicarle el prompt de normativa.
 */
function promptForRoute(route: Route): string | null {
  switch (route) {
    case 'normativa':
      return NORMATIVA_VALIDATOR_PROMPT;
    case 'eligibility':
      return ELIGIBILITY_VALIDATOR_PROMPT;
    // CCSE no es asesoramiento legal: la corrección y su fuente salen del banco de preguntas.
    case 'ccse':
    case 'out_of_scope':
      return null;
    default: {
      const unknown: never = route;
      throw new Error(`[validator] ruta sin prompt de validación: "${String(unknown)}"`);
    }
  }
}

/**
 * Valida una respuesta de normativa o elegibilidad contra las fuentes que usó el agente
 * (fragmentos del corpus o salida de compute_eligibility).
 */
export async function runValidatorAgent(
  response: string,
  route: Route,
  sources: string[],
): Promise<ValidatorResult> {
  // Fuera del try/catch: un error de configuración no debe disfrazarse de rechazo fail-secure.
  const prompt = promptForRoute(route);
  if (prompt === null) return { valid: true, reason: 'skipped' };

  // Determinista y sin LLM: una norma derogada nunca se muestra (SPEC 08).
  const repealed = findRepealedNorms(response);
  if (repealed.length > 0) {
    return {
      valid: false,
      reason: `repealed_norm:${repealed.join(',')}`,
      correction: repealedCorrection(repealed),
    };
  }
  // Determinista: un plazo del art. 22 atribuido al grupo equivocado (Haiku 4.5 no lo detecta)
  // o un plazo general distinto de 10 años (SPEC 10).
  const wrongPeriods = findWrongResidencePeriods(response);
  if (wrongPeriods.length > 0) {
    return {
      valid: false,
      reason: `wrong_period:${wrongPeriods.map(describeWrongPeriod).join('; ')}`,
      correction: periodCorrection(wrongPeriods),
    };
  }

  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) return { valid: true, reason: 'skipped' };

  try {
    const model = new ChatAnthropic({
      model: process.env.VALIDATOR_MODEL ?? 'claude-haiku-4-5-20251001',
      apiKey,
      temperature: 0,
    });
    const validator = strictStructuredOutput(model, ValidatorSchema, 'validation_result');

    const output = await validator.invoke([
      {
        role: 'user',
        content: `${prompt}

${formatSources(sources)}

Response to validate:
${response}`,
      },
    ]);
    return toResult(output, sources.length);
  } catch (err) {
    // Fail-secure: ante error del validator (timeout, rate-limit), rechazar la respuesta
    console.error('[validator] error — fail-secure reject applied:', String(err));
    return { valid: false, reason: 'validator_error_fail_secure' };
  }
}
