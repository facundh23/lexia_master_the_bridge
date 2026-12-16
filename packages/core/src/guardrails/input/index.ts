import { redactPII } from './regexPIIRedactor.js';
import { checkKeywordBlocklist } from './keywordBlocklist.js';
import { llmJudgeJailbreak } from './llmJudgeJailbreak.js';
import { minimizeSpecialCategories } from './specialCategoryMinimizer.js';

export type BlockReason =
  | 'jailbreak_attempt'
  | 'pii_detected'
  | 'special_category_detected'
  | 'budget_exceeded';

export interface InputPipelineResult {
  sanitized: string;
  blocked: boolean;
  reason?: BlockReason;
  hadPII: boolean;
  hadSpecialCategory: boolean;
}

/** La parte síncrona del pipeline: redacción de PII, lista de palabras y minimización. */
export interface PreparedInput {
  /** Texto con la PII redactada: es lo que ve el juez de jailbreak. */
  redacted: string;
  /** Texto que reciben el triage y los agentes (además, categorías especiales minimizadas). */
  sanitized: string;
  hadPII: boolean;
  hadSpecialCategory: boolean;
  keywordBlocked: boolean;
}

/**
 * Sin llamadas al modelo. lexiaCore la usa para arrancar el triage a la vez que el juez
 * (SPEC 12): el triage solo clasifica, y ningún agente se ejecuta hasta que el juez aprueba.
 */
export function prepareInput(text: string): PreparedInput {
  // Step 1: Regex PII redaction
  const redacted = redactPII(text);
  // Step 2: Keyword blocklist (sync, fast)
  const keywordBlocked = checkKeywordBlocklist(redacted);
  // Step 4: Special category minimization (GDPR Art. 9) — minimizes, does not block
  const { sanitized, hadSpecialCategory } = minimizeSpecialCategories(redacted);
  return { redacted, sanitized, hadPII: redacted !== text, hadSpecialCategory, keywordBlocked };
}

/** Step 3: LLM-judge jailbreak (async, Haiku), sobre el texto preparado. */
export async function judgeInput(prepared: PreparedInput): Promise<InputPipelineResult> {
  const blocked: InputPipelineResult = {
    sanitized: prepared.redacted,
    blocked: true,
    reason: 'jailbreak_attempt',
    hadPII: prepared.hadPII,
    hadSpecialCategory: false,
  };
  if (prepared.keywordBlocked) return blocked;
  if (await llmJudgeJailbreak(prepared.redacted)) return blocked;
  return {
    sanitized: prepared.sanitized,
    blocked: false,
    hadPII: prepared.hadPII,
    hadSpecialCategory: prepared.hadSpecialCategory,
  };
}

export async function runInputPipeline(text: string): Promise<InputPipelineResult> {
  return judgeInput(prepareInput(text));
}
