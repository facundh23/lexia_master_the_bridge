import { createReactAgent } from '@langchain/langgraph/prebuilt';
import { ChatAnthropic } from '@langchain/anthropic';
import { HumanMessage, AIMessage, SystemMessage } from '@langchain/core/messages';
import { createChromaClient } from '../../storage/chroma.js';
import { createEmbeddingClient } from '../../rag/embed.js';
import {
  createSearchCorpusTool,
  FRAGMENT_SEPARATOR,
  NO_VERIFIED_INFO,
  SEARCH_CORPUS_TOOL_NAME,
} from './tools.js';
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
  /** Fragmentos que devolvió search_corpus: el validador contrasta la respuesta con ellos. */
  sources: string[];
}

function extractSources(messages: Array<{ name?: unknown; content?: unknown }>): string[] {
  return messages
    .filter((m) => m.name === SEARCH_CORPUS_TOOL_NAME)
    .map((m) => extractTextContent(m.content))
    .filter((text) => text !== NO_VERIFIED_INFO)
    .flatMap((text) => text.split(FRAGMENT_SEPARATOR))
    .map((fragment) => fragment.trim())
    .filter((fragment) => fragment.length > 0);
}

export async function runNormativaAgent(input: AgentRunInput): Promise<AgentRunResult> {
  const model = new ChatAnthropic({
    model: process.env.ANTHROPIC_MODEL ?? 'claude-haiku-4-5-20251001',
    apiKey: process.env.ANTHROPIC_API_KEY,
    temperature: 0,
    clientOptions: {
      defaultHeaders: { 'anthropic-beta': 'prompt-caching-2024-07-31' },
    },
  });

  // Siempre: los embeddings son locales por defecto (EMBEDDING_PROVIDER), no dependen de OpenAI.
  const tools = [
    createSearchCorpusTool(
      createChromaClient(),
      createEmbeddingClient(),
      input.userId,
      input.vertical,
    ),
  ];

  const agent = createReactAgent({
    llm: model as any,
    tools,
  });

  const userContent = input.forceRetryWithCitationReminder
    ? retryContent(
        input.content,
        '[Por favor, incluye al menos una cita legal específica (artículo y norma) tomada de los fragmentos que devuelva search_corpus]',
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
    new HumanMessage(userContent),
  ];

  const result = await agent.invoke({ messages });

  const lastMessage = result.messages[result.messages.length - 1];
  const response = extractTextContent(lastMessage?.content);

  const { citations } = checkForCitations(response);

  await logAgentAction({
    agentId: AGENT_IDENTITIES.normativa.id,
    action: 'normativa_response',
    userId: input.userId,
    scopeUsed: 'read:rag_chunks',
    details: { citationsCount: citations.length },
  });

  return { response, citations, sources: extractSources(result.messages) };
}
