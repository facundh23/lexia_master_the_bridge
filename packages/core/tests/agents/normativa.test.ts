import { describe, it, expect, vi } from 'vitest';

// Mock LangGraph antes del import del módulo bajo test
vi.mock('@langchain/langgraph/prebuilt', () => ({
  createReactAgent: vi.fn().mockReturnValue({
    invoke: vi.fn().mockResolvedValue({
      messages: [
        {
          content:
            'Según el Art. 22 del Código Civil, el plazo es de 10 años de residencia legal en España.',
        },
      ],
    }),
  }),
}));

vi.mock('@langchain/anthropic', () => ({
  ChatAnthropic: vi.fn().mockImplementation(() => ({})),
}));

vi.mock('chromadb', () => ({
  ChromaClient: vi.fn().mockImplementation(() => ({
    getOrCreateCollection: vi.fn().mockResolvedValue({
      query: vi.fn().mockResolvedValue({
        ids: [['c1']],
        documents: [['El Art. 22 CC establece 10 años.']],
        distances: [[0.1]],
        metadatas: [
          [
            {
              vertical: 'nacionalidad_residencia',
              visibility: 'public',
              sourceType: 'codigo_civil',
              chunkIdx: 0,
              chunkHash: 'abc',
            },
          ],
        ],
      }),
    }),
  })),
}));

vi.mock('@langchain/openai', () => ({
  OpenAIEmbeddings: vi.fn().mockImplementation(() => ({
    embedQuery: vi.fn().mockResolvedValue(Array(1536).fill(0.1)),
  })),
}));

vi.mock('../../src/nhi/auditLogger.js', () => ({
  logAgentAction: vi.fn().mockResolvedValue(undefined),
}));

import { runNormativaAgent } from '../../src/agents/normativa/agent.js';
import { logAgentAction } from '../../src/nhi/auditLogger.js';
import { NO_VERIFIED_INFO } from '../../src/agents/normativa/tools.js';
import { NORMATIVA_SYSTEM_PROMPT } from '../../src/agents/normativa/prompt.js';
import { findRepealedNorms } from '../../src/legal/repealedNorms.js';

describe('runNormativaAgent', () => {
  it('returns a response string', async () => {
    const result = await runNormativaAgent({
      content: '¿Cuántos años de residencia necesito?',
      conversationHistory: [],
      userId: 'user-1',
      vertical: 'nacionalidad_residencia',
    });

    expect(typeof result.response).toBe('string');
    expect(result.response.length).toBeGreaterThan(0);
  });

  it('extracts citations from response', async () => {
    const result = await runNormativaAgent({
      content: '¿Cuántos años?',
      conversationHistory: [],
      userId: 'u1',
      vertical: 'nacionalidad_residencia',
    });

    expect(Array.isArray(result.citations)).toBe(true);
  });

  it('includes conversation history in messages', async () => {
    const { createReactAgent } = await import('@langchain/langgraph/prebuilt');
    const mockInvoke = vi.fn().mockResolvedValue({ messages: [{ content: 'respuesta' }] });
    vi.mocked(createReactAgent).mockReturnValueOnce({ invoke: mockInvoke } as never);

    await runNormativaAgent({
      content: 'Pregunta nueva',
      conversationHistory: [
        { role: 'user', content: 'Pregunta anterior' },
        { role: 'assistant', content: 'Respuesta anterior' },
      ],
      userId: 'u1',
      vertical: 'nacionalidad_residencia',
    });

    expect(mockInvoke).toHaveBeenCalledWith(
      expect.objectContaining({
        messages: expect.arrayContaining([
          expect.objectContaining({ content: 'Pregunta anterior' }),
          expect.objectContaining({ content: 'Respuesta anterior' }),
          expect.objectContaining({ content: 'Pregunta nueva' }),
        ]),
      }),
    );
  });

  it('crea la búsqueda en el corpus aunque no haya OPENAI_API_KEY', async () => {
    const { createReactAgent } = await import('@langchain/langgraph/prebuilt');
    const saved = process.env.OPENAI_API_KEY;
    delete process.env.OPENAI_API_KEY;
    vi.mocked(createReactAgent).mockClear();
    try {
      await runNormativaAgent({
        content: '¿Cuántos años?',
        conversationHistory: [],
        userId: 'u1',
        vertical: 'nacionalidad_residencia',
      });
    } finally {
      if (saved !== undefined) process.env.OPENAI_API_KEY = saved;
    }

    const { tools } = vi.mocked(createReactAgent).mock.calls[0]![0] as {
      tools: { name: string }[];
    };
    expect(tools.map((t) => t.name)).toEqual(['search_corpus']);
  });

  it('devuelve como sources los fragmentos que recuperó search_corpus', async () => {
    const { createReactAgent } = await import('@langchain/langgraph/prebuilt');
    const fragments =
      '[Fragmento 1 — codigo_civil (https://www.boe.es/x)]\nArtículo 22.1 del Código Civil.' +
      '\n\n---\n\n' +
      '[Fragmento 2 — BOE (https://www.boe.es/y)]\nRD 1004/2015, art. 11.3.';
    vi.mocked(createReactAgent).mockReturnValueOnce({
      invoke: vi.fn().mockResolvedValue({
        messages: [
          { content: 'pregunta' },
          { name: 'search_corpus', content: fragments },
          { name: 'search_corpus', content: NO_VERIFIED_INFO },
          { content: 'Según el Art. 22.1 del Código Civil, diez años.' },
        ],
      }),
    } as never);

    const result = await runNormativaAgent({
      content: '¿Cuántos años?',
      conversationHistory: [],
      userId: 'u1',
      vertical: 'nacionalidad_residencia',
    });

    expect(result.sources).toEqual([
      '[Fragmento 1 — codigo_civil (https://www.boe.es/x)]\nArtículo 22.1 del Código Civil.',
      '[Fragmento 2 — BOE (https://www.boe.es/y)]\nRD 1004/2015, art. 11.3.',
    ]);
  });

  it('sin búsqueda, sources está vacío', async () => {
    const result = await runNormativaAgent({
      content: '¿Cuántos años?',
      conversationHistory: [],
      userId: 'u1',
      vertical: 'nacionalidad_residencia',
    });
    expect(result.sources).toEqual([]);
  });

  it('el recordatorio del reintento no sugiere normas derogadas', async () => {
    const { createReactAgent } = await import('@langchain/langgraph/prebuilt');
    const mockInvoke = vi.fn().mockResolvedValue({ messages: [{ content: 'respuesta' }] });
    vi.mocked(createReactAgent).mockReturnValueOnce({ invoke: mockInvoke } as never);

    await runNormativaAgent({
      content: '¿Qué norma regula el CCSE?',
      conversationHistory: [],
      userId: 'u1',
      vertical: 'nacionalidad_residencia',
      forceRetryWithCitationReminder: true,
    });

    const { messages } = mockInvoke.mock.calls[0]![0] as { messages: { content: unknown }[] };
    const last = String(messages[messages.length - 1]!.content);
    expect(last).toMatch(/search_corpus/);
    expect(findRepealedNorms(last)).toEqual([]);
  });

  it('agrega la corrección del validador al reintento (SPEC 10)', async () => {
    const { createReactAgent } = await import('@langchain/langgraph/prebuilt');
    const mockInvoke = vi.fn().mockResolvedValue({ messages: [{ content: 'respuesta' }] });
    vi.mocked(createReactAgent).mockReturnValueOnce({ invoke: mockInvoke } as never);

    await runNormativaAgent({
      content: '¿Cuántos años necesito?',
      conversationHistory: [],
      userId: 'u1',
      vertical: 'nacionalidad_residencia',
      forceRetryWithCitationReminder: true,
      retryCorrection: '- plazo general: no son 5 años (art. 22.1 CC: 10 años).',
    });

    const { messages } = mockInvoke.mock.calls[0]![0] as { messages: { content: unknown }[] };
    const last = String(messages[messages.length - 1]!.content);
    expect(last).toContain('¿Cuántos años necesito?');
    expect(last).toContain('no son 5 años (art. 22.1 CC: 10 años)');
    expect(last).toMatch(/search_corpus/);
  });

  it('el prompt no trae datos legales de memoria ni normas derogadas', () => {
    expect(findRepealedNorms(NORMATIVA_SYSTEM_PROMPT)).toEqual([]);
    expect(NORMATIVA_SYSTEM_PROMPT).not.toMatch(/25 preguntas|45 minutos|REFERENCIA LEGAL/);
    expect(NORMATIVA_SYSTEM_PROMPT).toMatch(/search_corpus/);
  });

  it('registra la respuesta en el audit log con la identidad de normativa', async () => {
    vi.mocked(logAgentAction).mockClear();
    await runNormativaAgent({
      content: '¿Cuántos años?',
      conversationHistory: [],
      userId: 'u1',
      vertical: 'nacionalidad_residencia',
    });

    expect(logAgentAction).toHaveBeenCalledWith(
      expect.objectContaining({
        agentId: 'agent:normativa:v1',
        action: 'normativa_response',
        userId: 'u1',
        scopeUsed: 'read:rag_chunks',
      }),
    );
  });
});
