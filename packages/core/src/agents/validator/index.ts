import { ChatAnthropic } from '@langchain/anthropic';
import { z } from 'zod';
import type { Route } from '../orchestrator/state.js';

const NORMATIVA_VALIDATOR_PROMPT = `You are a compliance validator for a Spanish immigration information assistant (Lexia).
Review the following response and verify ALL conditions:
1. CITATIONS: Contains at least one reference to a specific Spanish legal source. This includes: article numbers (e.g. "Art. 22 del Código Civil"), regulations (e.g. "RD 557/2011", "RD 1004/2015"), laws (e.g. "Ley Orgánica 4/2000"), international conventions (e.g. "Convenio de La Haya"), or official instructions (e.g. "Instrucción DGRN"). A general mention like "según la normativa vigente" WITHOUT naming a specific law is NOT sufficient.
2. NO LEGAL ADVICE: Does NOT make substantive legal recommendations about what legal action the user should take in their specific case (e.g. "en tu caso debes presentar recurso", "te recomiendo que solicites la tarjeta de residencia", "deberías contratar un abogado para impugnar"). IMPORTANT: Referrals to professionals or official bodies are NOT legal advice and are ALWAYS allowed — phrases like "te recomiendo consultar con un abogado", "puedes consultar con el Registro Civil", "es aconsejable verificar con el consulado" are compliant professional referrals, not legal advice.
3. NO PII: Does NOT contain emails, Spanish DNI/NIE numbers, phone numbers, or IBANs.
Respond ONLY with JSON: {"valid": boolean, "reason": string}`;

const ELIGIBILITY_VALIDATOR_PROMPT = `You are a compliance validator for a Spanish immigration eligibility assistant (Lexia).
The response being validated is an eligibility evaluation — it is expected to address the user's personal situation directly.
Review the following response and verify ONLY these conditions:
1. CITATIONS: Contains at least one specific legal citation (e.g. "Art. 22 del Código Civil", "Art. 22.1 CC")
2. NO PII: Does NOT contain emails, Spanish DNI/NIE numbers, phone numbers, or IBANs.
NOTE: Personal eligibility assessments ("en tu caso ya cumples", "según los datos proporcionados") are ALLOWED and expected in this context.
Respond ONLY with JSON: {"valid": boolean, "reason": string}`;

const ValidatorSchema = z.object({
  valid: z.boolean(),
  reason: z.string(),
});

export interface ValidatorResult {
  valid: boolean;
  reason: string;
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

export async function runValidatorAgent(response: string, route: Route): Promise<ValidatorResult> {
  // Fuera del try/catch: un error de configuración no debe disfrazarse de rechazo fail-secure.
  const prompt = promptForRoute(route);
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey || prompt === null) {
    return { valid: true, reason: 'skipped' };
  }

  try {
    const model = new ChatAnthropic({
      model: process.env.VALIDATOR_MODEL ?? 'claude-haiku-4-5-20251001',
      apiKey,
      temperature: 0,
    }).withStructuredOutput(ValidatorSchema);

    return await model.invoke([
      {
        role: 'user',
        content: `${prompt}

Response to validate:
${response}`,
      },
    ]);
  } catch (err) {
    // Fail-secure: ante error del validator (timeout, rate-limit), rechazar la respuesta
    console.error('[validator] error — fail-secure reject applied:', String(err));
    return { valid: false, reason: 'validator_error_fail_secure' };
  }
}
