import { createReactAgent } from '@langchain/langgraph/prebuilt';
import { ChatAnthropic } from '@langchain/anthropic';
import { HumanMessage, AIMessage, SystemMessage } from '@langchain/core/messages';
import { tool } from '@langchain/core/tools';
import { z } from 'zod';
import {
  computeEligibility,
  SPECIAL_CIRCUMSTANCES,
  todayInMadrid,
  type EligibilityResult,
  type SpecialCircumstance,
} from './tool.js';
import { ELIGIBILITY_LEGAL_REFERENCE, ELIGIBILITY_SYSTEM_PROMPT } from './prompt.js';
import { sanitizeHistory } from '../../guardrails/input/sanitizeHistory.js';
import { logAgentAction } from '../../nhi/auditLogger.js';
import { AGENT_IDENTITIES } from '../../nhi/agentIdentities.js';
import { retryContent } from '../retryContent.js';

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

export interface EligibilityAgentInput {
  content: string;
  userId?: string;
  caseData?: {
    countryOrigin?: string;
    arrivalDate?: string;
    residenceStatus?: string;
    hasChildren?: boolean;
  };
  conversationHistory: Array<{ role: 'user' | 'assistant'; content: string }>;
  forceRetryWithCitationReminder?: boolean;
  /** Corrección fija del validador tras un rechazo determinista (SPEC 10). */
  retryCorrection?: string;
}

export interface EligibilityAgentResult {
  response: string;
  citations: string[];
  /** Resultado de la última llamada a compute_eligibility de este turno, si la hubo. */
  eligibility?: EligibilityResult;
  /** Referencia legal y salidas de compute_eligibility de este turno: el validador contrasta con ellas. */
  sources: string[];
}

const FALLBACK_CITATION = 'Art. 22.1 del Código Civil';

/**
 * Última salida de compute_eligibility entre los mensajes nuevos del turno (los posteriores a la
 * entrada), igual que collectToolOutputs en el agente CCSE. Una salida que no es JSON se ignora.
 */
function lastEligibilityOutput(messages: any[], inputCount: number): EligibilityResult | undefined {
  let last: EligibilityResult | undefined;
  for (const m of messages.slice(inputCount)) {
    if (m?.name !== 'compute_eligibility' || typeof m?.tool_call_id !== 'string') continue;
    try {
      const output = JSON.parse(extractTextContent(m.content));
      if (output && typeof output === 'object' && typeof output.legalBasis === 'string') {
        last = output as EligibilityResult;
      }
    } catch {
      // Sin JSON no hay resultado que propagar.
    }
  }
  return last;
}

/** Salidas en texto de compute_eligibility entre los mensajes nuevos del turno. */
function eligibilityToolOutputs(messages: any[], inputCount: number): string[] {
  return messages
    .slice(inputCount)
    .filter((m) => m?.name === 'compute_eligibility' && typeof m?.tool_call_id === 'string')
    .map((m) => extractTextContent(m.content));
}

/** "Art. 22.2.d CC — casado/a…" → "Art. 22.2.d CC". */
function citationFrom(legalBasis: string): string {
  return legalBasis.split(' — ')[0]!.trim();
}

const eligibilityTool = tool(
  ({
    countryOrigin,
    arrivalDate,
    residenceStatus,
    specialCircumstance,
  }: {
    countryOrigin?: string;
    arrivalDate?: string;
    residenceStatus?: string;
    specialCircumstance?: SpecialCircumstance;
  }) => {
    const result = computeEligibility({
      countryOrigin,
      arrivalDate,
      residenceStatus,
      specialCircumstance,
    });
    return JSON.stringify(result, null, 2);
  },
  {
    name: 'compute_eligibility',
    description:
      'Calcula si el usuario cumple el requisito de tiempo de residencia para la nacionalidad española (art. 22 CC). Devuelve el plazo, la fecha en que se cumple (eligibleFrom), la base legal y, si hace falta, una pregunta de seguimiento (followUpQuestion) o un motivo de revisión (reviewReason).',
    schema: z.object({
      countryOrigin: z.string().optional().describe('País de origen del usuario'),
      arrivalDate: z
        .string()
        .optional()
        .describe(
          'Fecha de inicio de la residencia legal en España (primera autorización de residencia), en formato YYYY-MM-DD. No es la fecha de llegada.',
        ),
      residenceStatus: z
        .string()
        .optional()
        .describe('Situación actual: legal, irregular, refugiado o apatrida'),
      specialCircumstance: z
        .enum(SPECIAL_CIRCUMSTANCES)
        .optional()
        .describe(
          'Circunstancia que reduce el plazo. Rellénala SOLO si el usuario la dijo explícitamente; si no se sabe, omítela. ' +
            'born_in_spain: nació en España (22.2.a). ' +
            'option_not_exercised: no ejercitó a tiempo la facultad de optar (22.2.b). ' +
            'spanish_guardianship: estuvo dos años seguidos bajo tutela, curatela, guarda o acogimiento español (22.2.c). ' +
            'married_to_spaniard: lleva al menos un año casado/a con español/a, sin separación (22.2.d). ' +
            'widow_of_spaniard: viudo/a de español/a sin separación al fallecer (22.2.e). ' +
            'spanish_ancestry: nació fuera de España de padre, madre, abuelo o abuela originariamente españoles (22.2.f). ' +
            'sephardic_origin: origen sefardí (22.1, 2 años). ' +
            'none: el usuario dijo que no se da ninguna.',
        ),
    }),
  },
);

function getThinkingBudget(caseData?: EligibilityAgentInput['caseData']): number {
  // Complex case (has specific data to reason about) → more tokens
  // General query → lighter budget
  const hasComplexData =
    caseData && (caseData.countryOrigin || caseData.arrivalDate || caseData.residenceStatus);
  return hasComplexData ? 8000 : 3000;
}

export async function runEligibilityAgent(
  input: EligibilityAgentInput,
): Promise<EligibilityAgentResult> {
  const thinkingBudget = getThinkingBudget(input.caseData);
  const model = new ChatAnthropic({
    model:
      process.env.ANTHROPIC_THINKING_MODEL ?? process.env.ANTHROPIC_MODEL ?? 'claude-sonnet-4-6',
    apiKey: process.env.ANTHROPIC_API_KEY,
    // temperature must be 1 when extended thinking is enabled
    temperature: 1,
    maxTokens: thinkingBudget + 4096,
    thinking: { type: 'enabled', budget_tokens: thinkingBudget } as any,
    clientOptions: {
      defaultHeaders: { 'anthropic-beta': 'prompt-caching-2024-07-31' },
    },
  });

  const agent = createReactAgent({
    llm: model as any,
    tools: [eligibilityTool],
  });

  const caseContext = input.caseData
    ? `\n\nDatos del expediente del usuario: país de origen: ${input.caseData.countryOrigin ?? 'no especificado'}, fecha de llegada a España (no necesariamente el inicio de la residencia legal): ${input.caseData.arrivalDate ?? 'no especificada'}, estado de residencia: ${input.caseData.residenceStatus ?? 'no especificado'}${input.caseData.hasChildren ? ', tiene hijos menores de edad.' : '.'}`
    : '';

  const safeHistory = sanitizeHistory(input.conversationHistory);
  const systemContent: any[] = [
    { type: 'text', text: ELIGIBILITY_SYSTEM_PROMPT, cache_control: { type: 'ephemeral' } },
  ];
  if (caseContext) systemContent.push({ type: 'text', text: caseContext });
  // Fuera del bloque cacheado: cambia cada día. Sin ella, el LLM calcula "hace 3 años" desde
  // su propia idea de la fecha actual y pasa a la tool una fecha de inicio equivocada.
  systemContent.push({
    type: 'text',
    text: `Fecha de hoy: ${todayInMadrid(new Date())} (Madrid). Úsala para convertir expresiones como "hace 3 años" en la fecha de inicio que pasas a la herramienta.`,
  });

  const userContent = input.forceRetryWithCitationReminder
    ? retryContent(
        input.content,
        '[Por favor, incluye al menos una cita legal específica como "Art. 22.1 del Código Civil" en tu respuesta]',
        input.retryCorrection,
      )
    : input.content;

  const messages = [
    new SystemMessage({ content: systemContent }),
    ...safeHistory.map((m) =>
      m.role === 'user' ? new HumanMessage(m.content) : new AIMessage(m.content),
    ),
    new HumanMessage(userContent),
  ];

  const result = await agent.invoke({ messages });

  const lastMessage = result.messages[result.messages.length - 1];
  const response = extractTextContent(lastMessage?.content);

  await logAgentAction({
    agentId: AGENT_IDENTITIES.eligibility.id,
    action: 'eligibility_response',
    userId: input.userId ?? 'anonymous',
    scopeUsed: 'read:user_case',
    details: { thinkingBudget },
  });

  const eligibility = lastEligibilityOutput(result.messages, messages.length);

  return {
    response,
    citations: [eligibility ? citationFrom(eligibility.legalBasis) : FALLBACK_CITATION],
    ...(eligibility && { eligibility }),
    sources: [
      ELIGIBILITY_LEGAL_REFERENCE,
      ...eligibilityToolOutputs(result.messages, messages.length),
    ],
  };
}
