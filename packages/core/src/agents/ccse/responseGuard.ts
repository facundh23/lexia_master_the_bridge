/**
 * Guard determinista sobre la respuesta del agente CCSE.
 *
 * El agente no pasa por el validator (no da asesoramiento legal), pero sí puede inventar datos
 * del simulacro: una corrección, una pregunta, el progreso o el resultado final. Todo eso tiene
 * que salir, copiado literalmente, de una tool de este turno o del estado leído de la base.
 * Si no, la respuesta se reemplaza por una construida en código (fail-secure).
 */

export interface CcseToolOutput {
  name: string;
  output: Record<string, any>;
}

export type CcseGuardReason =
  | 'correction_without_tool'
  | 'correction_mismatch'
  | 'source_not_from_tool'
  | 'question_not_from_tool'
  | 'progress_not_from_tool'
  | 'result_not_from_tool';

export type CcseGuardResult = { ok: true } | { ok: false; reason: CcseGuardReason };

export interface CcseGuardContext {
  /** Textos del estado del intento que el agente recibió en el system prompt. */
  stateTexts: string[];
}

const CORRECTION_RE = /✅|❌|¡Correcto!|\bIncorrecto\b|Respuesta correcta:|Tu respuesta:/i;
// Con o sin negrita: una pregunta inventada sin formato también cuenta.
const QUESTION_HEADER_RE = /(?:\*\*)?Pregunta \d+ de \d+:/g;
// Bloque completo de una pregunta: cabecera, enunciado y opciones a) a d).
const QUESTION_BLOCK_RE = /\*\*Pregunta \d+ de \d+:\*\*[\s\S]*?\n\n(?:[a-d]\) [^\n]*(?:\n|$))+/g;
const PROGRESS_RE = /Llevas\s+\d+\s+de\s+\d+[^.\n]*\.?/g;
const RESULT_RE = /Resultado:[^\n]*/g;

/** Quita la negrita y los espacios para comparar valores de una línea. */
const clean = (s: string) => s.replace(/\*+/g, '').trim();

function lineValues(text: string, label: string): string[] {
  const re = new RegExp(`${label}:\\s*([^\\n]+)`, 'gi');
  return [...text.matchAll(re)].map((m) => clean(m[1]!));
}

function successfulAnswers(tools: CcseToolOutput[]) {
  return tools
    .filter((t) => t.name === 'answer_ccse_question' && !t.output.error)
    .map((t) => t.output);
}

/** Textos que el agente puede copiar: displays, progressText, resultText y el estado. */
function allowedTexts(tools: CcseToolOutput[], ctx: CcseGuardContext): string[] {
  const texts = [...ctx.stateTexts];
  for (const { output } of tools) {
    for (const key of ['display', 'nextDisplay', 'progressText']) {
      if (typeof output[key] === 'string') texts.push(output[key]);
    }
    if (typeof output.finished?.resultText === 'string') texts.push(output.finished.resultText);
  }
  return texts;
}

function checkCorrection(response: string, tools: CcseToolOutput[]): CcseGuardResult {
  if (!CORRECTION_RE.test(response)) return { ok: true };

  const answers = successfulAnswers(tools);
  if (answers.length === 0) return { ok: false, reason: 'correction_without_tool' };

  if (response.includes('✅') && !answers.some((a) => a.isCorrect === true)) {
    return { ok: false, reason: 'correction_mismatch' };
  }
  if (response.includes('❌') && !answers.some((a) => a.isCorrect === false)) {
    return { ok: false, reason: 'correction_mismatch' };
  }

  const recorded = answers.map((a) => clean(String(a.recordedAnswer ?? '')));
  const correct = answers.map((a) => clean(String(a.correctAnswer ?? '')));
  const mismatch =
    lineValues(response, 'Tu respuesta').some((v) => !recorded.includes(v)) ||
    lineValues(response, 'Respuesta correcta').some((v) => !correct.includes(v));
  if (mismatch) return { ok: false, reason: 'correction_mismatch' };

  return { ok: true };
}

function checkSource(response: string, tools: CcseToolOutput[]): CcseGuardResult {
  const sources = successfulAnswers(tools)
    .map((a) => a.source)
    .filter((s): s is string => typeof s === 'string')
    .map(clean);
  const invented = lineValues(response, 'Fuente').some((v) => !sources.includes(v));
  return invented ? { ok: false, reason: 'source_not_from_tool' } : { ok: true };
}

function checkQuestions(response: string, allowed: string[]): CcseGuardResult {
  const blocks = allowed.flatMap((t) =>
    [...t.matchAll(QUESTION_BLOCK_RE)].map((m) => m[0].replace(/\n$/, '')),
  );
  for (const header of response.matchAll(QUESTION_HEADER_RE)) {
    // La cabecera tiene que ser el inicio de un bloque permitido copiado entero.
    if (!blocks.some((b) => response.startsWith(b, header.index))) {
      return { ok: false, reason: 'question_not_from_tool' };
    }
  }
  return { ok: true };
}

function checkCopied(
  response: string,
  re: RegExp,
  allowed: string[],
  reason: CcseGuardReason,
): CcseGuardResult {
  for (const m of response.matchAll(re)) {
    const text = clean(m[0]);
    if (!allowed.some((a) => clean(a).includes(text))) return { ok: false, reason };
  }
  return { ok: true };
}

export function checkCcseResponse(
  response: string,
  tools: CcseToolOutput[],
  ctx: CcseGuardContext,
): CcseGuardResult {
  const allowed = allowedTexts(tools, ctx);
  const checks = [
    () => checkCorrection(response, tools),
    () => checkSource(response, tools),
    () => checkQuestions(response, allowed),
    () => checkCopied(response, PROGRESS_RE, allowed, 'progress_not_from_tool'),
    () => checkCopied(response, RESULT_RE, allowed, 'result_not_from_tool'),
  ];
  for (const check of checks) {
    const result = check();
    if (!result.ok) return result;
  }
  return { ok: true };
}

/**
 * Respuesta construida solo con datos de las tools o de la base. Se usa cuando el texto del LLM
 * no pasa el guard y en el atajo de una letra suelta, que no pasa por el LLM. La última tool
 * útil del turno manda.
 */
export function buildCcseFallback(
  tools: CcseToolOutput[],
  pendingQuestionDisplay: string | null,
  reason?: CcseGuardReason,
): string {
  for (const { name, output } of [...tools].reverse()) {
    if (name === 'answer_ccse_question' && !output.error) {
      const lines = [
        output.isCorrect ? '✅ ¡Correcto!' : '❌ Incorrecto.',
        `Tu respuesta: ${output.recordedAnswer}`,
        `Respuesta correcta: ${output.correctAnswer}`,
      ];
      if (typeof output.source === 'string') lines.push(`Fuente: ${output.source}`);
      const next = output.finished?.resultText ?? output.nextDisplay;
      return next ? `${lines.join('\n')}\n\n${next}` : lines.join('\n');
    }
    if (name === 'start_ccse_quiz' && output.error === 'ACTIVE_ATTEMPT_EXISTS') {
      return `Ya tienes un simulacro abierto. ${output.progressText}\n\n¿Quieres retomarlo o abandonarlo para empezar uno nuevo?`;
    }
    if (name === 'start_ccse_quiz' && typeof output.display === 'string') {
      return output.display;
    }
  }
  if (pendingQuestionDisplay) {
    // Si el LLM corrigió sin llamar a la tool, la respuesta no quedó registrada: hay que decirlo.
    const intro =
      reason === 'correction_without_tool'
        ? 'No llegué a registrar tu respuesta. ¿Me la repites?'
        : 'Seguimos con el simulacro.';
    return `${intro}\n\n${pendingQuestionDisplay}`;
  }
  return '¿Quieres empezar un simulacro del CCSE? Dime "empezar" y te muestro la primera pregunta.';
}
