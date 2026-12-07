import { createReactAgent } from '@langchain/langgraph/prebuilt';
import { ChatAnthropic } from '@langchain/anthropic';
import { HumanMessage, AIMessage, SystemMessage } from '@langchain/core/messages';
import { tool } from '@langchain/core/tools';
import { z } from 'zod';
import {
  abandonCcseAttempt,
  answerCcseQuestion,
  getActiveCcseAttempt,
  startCcseAttempt,
  type ActiveCcseAttempt,
  type CcseQuestionView,
} from './agent.js';
import { CCSE_SYSTEM_PROMPT } from './prompt.js';
import { buildCcseFallback, checkCcseResponse, type CcseToolOutput } from './responseGuard.js';
import { sanitizeHistory } from '../../guardrails/input/sanitizeHistory.js';
import { logAgentAction } from '../../nhi/auditLogger.js';
import { AGENT_IDENTITIES } from '../../nhi/agentIdentities.js';

const QUIZ_SIZE = 25;
const LETTERS = ['a', 'b', 'c', 'd'] as const;
type Letter = (typeof LETTERS)[number];

export interface CcseChatInput {
  content: string;
  userId: string;
  conversationHistory: Array<{ role: 'user' | 'assistant'; content: string }>;
}

export interface CcseChatResult {
  response: string;
  citations: string[];
}

function optionLabel(index: number, options: string[]): string {
  return `${LETTERS[index] ?? '?'}) ${options[index] ?? ''}`;
}

/** Texto fijo de una pregunta: el agente lo copia tal cual para no reescribir las opciones. */
export function formatCcseQuestion(question: CcseQuestionView, total: number): string {
  const options = question.options.map((_, i) => optionLabel(i, question.options)).join('\n');
  return `**Pregunta ${question.position + 1} de ${total}:** ${question.questionText}\n\n${options}`;
}

/** Texto fijo del progreso: el LLM lo copia en vez de contar (contaba mal). */
export function formatCcseProgress(answered: number, total: number, correct: number): string {
  const preguntas = answered === 1 ? 'pregunta respondida' : 'preguntas respondidas';
  const correctas = correct === 1 ? 'correcta' : 'correctas';
  return `Llevas ${answered} de ${total} ${preguntas} (${correct} ${correctas}).`;
}

/** Texto fijo del resultado final: el guard comprueba que el agente lo copie tal cual. */
export function formatCcseResult(score: number, maxScore: number, passed: boolean): string {
  const percent = Math.round((score / Math.max(maxScore, 1)) * 100);
  return `Resultado: ${score} de ${maxScore} aciertos (${percent}%). ${passed ? 'APROBADO' : 'NO APROBADO'}.`;
}

function describeState(active: ActiveCcseAttempt | null): string {
  if (!active || !active.nextQuestion) {
    return 'Estado actual: No hay ningún simulacro abierto.';
  }
  return [
    'Estado actual: hay un simulacro abierto.',
    `progressText: ${formatCcseProgress(active.answered, active.total, active.correct)}`,
    `La pregunta pendiente es la número ${active.nextQuestion.position + 1}:`,
    formatCcseQuestion(active.nextQuestion, active.total),
  ].join('\n');
}

const json = (value: unknown) => JSON.stringify(value);

/**
 * Registra la respuesta a la pregunta pendiente. La comparten la tool del LLM y el atajo de una
 * letra suelta, para que las dos registren y devuelvan exactamente lo mismo.
 */
async function answerPendingQuestion(
  userId: string,
  questionNumber: number,
  option: Letter,
): Promise<Record<string, any>> {
  const active = await getActiveCcseAttempt(userId);
  const current = active?.nextQuestion;
  if (!active || !current) return { error: 'NO_ACTIVE_ATTEMPT' };
  if (questionNumber !== current.position + 1) {
    return {
      error: 'NOT_CURRENT_QUESTION',
      currentQuestionNumber: current.position + 1,
      display: formatCcseQuestion(current, active.total),
    };
  }

  const selected = LETTERS.indexOf(option);
  const result = await answerCcseQuestion(userId, current.questionId, selected);
  if (!result.ok) return { error: result.error };

  return {
    isCorrect: result.isCorrect,
    recordedAnswer: optionLabel(result.selectedOption, current.options),
    correctAnswer: optionLabel(result.correctOption, current.options),
    source: result.source,
    progress: result.progress,
    nextDisplay: result.nextQuestion
      ? formatCcseQuestion(result.nextQuestion, result.progress.total)
      : null,
    finished: result.finished
      ? {
          ...result.finished,
          percent: Math.round(
            (result.finished.score / Math.max(result.finished.maxScore, 1)) * 100,
          ),
          resultText: formatCcseResult(
            result.finished.score,
            result.finished.maxScore,
            result.finished.passed,
          ),
        }
      : null,
  };
}

/**
 * Letra de una respuesta que es solo eso: "c", "C", "c)", "la c", "opción b". Devuelve null para
 * cualquier otra cosa ("la segunda", "c, creo"), que interpreta el LLM.
 */
export function parseOptionLetter(content: string): Letter | null {
  const text = content
    .trim()
    .toLowerCase()
    .replace(/^["'«“]+|["'»”.!]+$/g, '')
    .trim();
  const match = /^(?:la\s+|opci[oó]n\s+)?([a-d])\s*\)?$/.exec(text);
  return match ? (match[1] as Letter) : null;
}

/**
 * Tools del simulacro atadas al userId del request. El LLM nunca propone un userId ni un
 * attemptId: el intento se resuelve en la base. Para responder, el LLM indica el número de
 * pregunta que vio el usuario y la letra; la traducción a índice la hace el código.
 */
export function createCcseTools(userId: string) {
  const getActive = tool(
    async () => {
      const active = await getActiveCcseAttempt(userId);
      if (!active?.nextQuestion) return json({ status: 'none' });
      return json({
        status: 'active',
        progress: { answered: active.answered, total: active.total, correct: active.correct },
        display: formatCcseQuestion(active.nextQuestion, active.total),
      });
    },
    {
      name: 'get_active_ccse_attempt',
      description:
        'Devuelve el progreso del simulacro CCSE abierto del usuario y su pregunta pendiente, o status "none" si no hay ninguno.',
      schema: z.object({}),
    },
  );

  const start = tool(
    async () => {
      const result = await startCcseAttempt(userId, QUIZ_SIZE);
      if (result.ok) {
        const q = result.attempt.nextQuestion!;
        return json({ status: 'started', display: formatCcseQuestion(q, result.attempt.total) });
      }
      if (result.error === 'ACTIVE_ATTEMPT_EXISTS') {
        return json({
          error: 'ACTIVE_ATTEMPT_EXISTS',
          progress: { answered: result.active.answered, total: result.active.total },
          progressText: formatCcseProgress(
            result.active.answered,
            result.active.total,
            result.active.correct,
          ),
        });
      }
      return json({ error: 'NO_QUESTIONS' });
    },
    {
      name: 'start_ccse_quiz',
      description:
        'Empieza un simulacro CCSE de 25 preguntas. Falla con ACTIVE_ATTEMPT_EXISTS si el usuario ya tiene uno abierto.',
      schema: z.object({}),
    },
  );

  const answer = tool(
    async ({ questionNumber, option }: { questionNumber: number; option: Letter }) =>
      json(await answerPendingQuestion(userId, questionNumber, option)),
    {
      name: 'answer_ccse_question',
      description:
        'Registra la respuesta del usuario a la pregunta pendiente del simulacro CCSE y devuelve la corrección, la fuente y la siguiente pregunta.',
      schema: z.object({
        questionNumber: z
          .number()
          .int()
          .min(1)
          .describe('Número de la pregunta pendiente tal como se le mostró al usuario (1 a 25).'),
        option: z.enum(LETTERS).describe('Letra de la opción elegida por el usuario.'),
      }),
    },
  );

  const abandon = tool(
    async () => {
      const result = await abandonCcseAttempt(userId);
      return json(result.ok ? { status: 'abandoned' } : { error: result.error });
    },
    {
      name: 'abandon_ccse_attempt',
      description:
        'Cierra sin puntaje el simulacro CCSE abierto del usuario. Úsala solo si el usuario lo pide expresamente.',
      schema: z.object({}),
    },
  );

  return [getActive, start, answer, abandon];
}

function extractTextContent(content: unknown): string {
  if (!content) return '';
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content
      .filter((b: any) => b?.type === 'text')
      .map((b: any) => b.text ?? '')
      .join('');
  }
  return String(content);
}

/** Salidas de las tools llamadas en este turno (los mensajes nuevos tras la entrada). */
function collectToolOutputs(messages: any[], inputCount: number): CcseToolOutput[] {
  const outputs: CcseToolOutput[] = [];
  for (const m of messages.slice(inputCount)) {
    if (typeof m?.tool_call_id !== 'string' || typeof m?.name !== 'string') continue;
    try {
      const output = JSON.parse(extractTextContent(m.content));
      if (output && typeof output === 'object') outputs.push({ name: m.name, output });
    } catch {
      // Una tool que no devolvió JSON no aporta datos permitidos.
    }
  }
  return outputs;
}

export async function runCcseAgent(input: CcseChatInput): Promise<CcseChatResult> {
  // El estado sale de la base en cada turno: el historial del chat solo guarda texto.
  const active = await getActiveCcseAttempt(input.userId);

  // Atajo: con un intento abierto, una letra suelta se registra en código, sin LLM. Es el caso
  // más común, y así el LLM no puede saltarse la tool ni traducir mal la letra. Si el registro
  // falla (por ejemplo, otra pestaña respondió antes), sigue el camino normal.
  const letter = parseOptionLetter(input.content);
  if (active?.nextQuestion && letter) {
    const output = await answerPendingQuestion(
      input.userId,
      active.nextQuestion.position + 1,
      letter,
    );
    if (!output.error) {
      await logAgentAction({
        agentId: AGENT_IDENTITIES.ccse.id,
        action: 'ccse_chat_response',
        userId: input.userId,
        scopeUsed: 'read:ccse_bank',
        details: { hadActiveAttempt: true, fastPath: true },
      });
      const response = buildCcseFallback([{ name: 'answer_ccse_question', output }], null);
      return { response, citations: [] };
    }
  }

  const model = new ChatAnthropic({
    model: process.env.CCSE_MODEL ?? 'claude-haiku-4-5-20251001',
    apiKey: process.env.ANTHROPIC_API_KEY,
    temperature: 0,
    maxTokens: 1024,
  });

  const agent = createReactAgent({ llm: model as any, tools: createCcseTools(input.userId) });

  const messages = [
    new SystemMessage(`${CCSE_SYSTEM_PROMPT}\n\n${describeState(active)}`),
    ...sanitizeHistory(input.conversationHistory).map((m) =>
      m.role === 'user' ? new HumanMessage(m.content) : new AIMessage(m.content),
    ),
    new HumanMessage(input.content),
  ];

  const result = await agent.invoke({ messages });
  const draft = extractTextContent(result.messages[result.messages.length - 1]?.content);

  // Fail-secure: si el texto trae datos del simulacro que no salen de una tool o del estado,
  // se descarta y se responde con un texto armado en código.
  const toolOutputs = collectToolOutputs(result.messages, messages.length);
  const check = checkCcseResponse(draft, toolOutputs, { stateTexts: [describeState(active)] });
  let response = draft;
  if (!check.ok) {
    const now = await getActiveCcseAttempt(input.userId);
    const pending = now?.nextQuestion ? formatCcseQuestion(now.nextQuestion, now.total) : null;
    response = buildCcseFallback(toolOutputs, pending, check.reason);
    await logAgentAction({
      agentId: AGENT_IDENTITIES.ccse.id,
      action: 'ccse_response_rejected',
      userId: input.userId,
      scopeUsed: 'read:ccse_bank',
      details: { reason: check.reason },
    });
  }

  await logAgentAction({
    agentId: AGENT_IDENTITIES.ccse.id,
    action: 'ccse_chat_response',
    userId: input.userId,
    scopeUsed: 'read:ccse_bank',
    details: { hadActiveAttempt: active !== null },
  });

  return { response, citations: [] };
}
