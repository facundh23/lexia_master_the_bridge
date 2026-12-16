import { ChatAnthropic } from '@langchain/anthropic';
import { HumanMessage, AIMessage, SystemMessage } from '@langchain/core/messages';
import { createChromaClient } from '../../storage/chroma.js';
import { createEmbeddingClient } from '../../rag/embed.js';
import { FRAGMENT_SEPARATOR, NO_VERIFIED_INFO, searchCorpus } from './tools.js';
import { NORMATIVA_SYSTEM_PROMPT } from './prompt.js';
import { sanitizeHistory } from '../../guardrails/input/sanitizeHistory.js';
import { checkForCitations } from '../../guardrails/output/citationEnforcer.js';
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

export interface AgentRunInput {
  content: string;
  conversationHistory: Array<{ role: 'user' | 'assistant'; content: string }>;
  userId: string;
  vertical: string;
  forceRetryWithCitationReminder?: boolean;
  /** Corrección fija del validador tras un rechazo determinista (SPEC 10). */
  retryCorrection?: string;
}

export interface AgentRunResult {
  response: string;
  citations: string[];
  /** Fragmentos de la búsqueda en el corpus: el validador contrasta la respuesta con ellos. */
  sources: string[];
}

/** Los fragmentos van delante de la pregunta, en el mismo mensaje (SPEC 12). */
function withFragments(fragments: string[], question: string): string {
  const body = fragments.length > 0 ? fragments.join(FRAGMENT_SEPARATOR) : NO_VERIFIED_INFO;
  return `<fragmentos>\n${body}\n</fragmentos>\n\n${question}`;
}

export async function runNormativaAgent(input: AgentRunInput): Promise<AgentRunResult> {
  // Primero la búsqueda y después una sola llamada al modelo (SPEC 12). Se busca con la
  // pregunta, no con el recordatorio del reintento. Los embeddings son locales por defecto.
  const fragments = await searchCorpus(
    createChromaClient(),
    createEmbeddingClient(),
    input.content,
    {
      userId: input.userId,
      vertical: input.vertical,
    },
  );

  const model = new ChatAnthropic({
    model: process.env.ANTHROPIC_MODEL ?? 'claude-haiku-4-5-20251001',
    apiKey: process.env.ANTHROPIC_API_KEY,
    temperature: 0,
    clientOptions: {
      defaultHeaders: { 'anthropic-beta': 'prompt-caching-2024-07-31' },
    },
  });

  const userContent = input.forceRetryWithCitationReminder
    ? retryContent(
        input.content,
        '[Por favor, incluye al menos una cita legal específica (artículo y norma) tomada de los fragmentos]',
        input.retryCorrection,
      )
    : input.content;

  const safeHistory = sanitizeHistory(input.conversationHistory);
  const messages = [
    new SystemMessage({
      content: [
        {
          type: 'text',
          text: NORMATIVA_SYSTEM_PROMPT,
          cache_control: { type: 'ephemeral' },
        } as any,
      ],
    }),
    ...safeHistory.map((m) =>
      m.role === 'user' ? new HumanMessage(m.content) : new AIMessage(m.content),
    ),
    new HumanMessage(withFragments(fragments, userContent)),
  ];

  const reply = await model.invoke(messages);
  const response = extractTextContent(reply.content);

  const { citations } = checkForCitations(response);

  await logAgentAction({
    agentId: AGENT_IDENTITIES.normativa.id,
    action: 'normativa_response',
    userId: input.userId,
    scopeUsed: 'read:rag_chunks',
    details: { citationsCount: citations.length },
  });

  return { response, citations, sources: fragments };
}
