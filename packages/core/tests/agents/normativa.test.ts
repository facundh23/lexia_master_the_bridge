import { describe, it, expect, vi, beforeEach } from 'vitest';

const modelInvoke = vi.fn();
vi.mock('@langchain/anthropic', () => ({
  ChatAnthropic: vi.fn().mockImplementation(() => ({ invoke: modelInvoke })),
}));

vi.mock('../../src/storage/chroma.js', () => ({ createChromaClient: vi.fn(() => ({})) }));
vi.mock('../../src/rag/embed.js', () => ({ createEmbeddingClient: vi.fn(() => ({})) }));

vi.mock('../../src/agents/normativa/tools.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/agents/normativa/tools.js')>()),
  searchCorpus: vi.fn(),
}));

vi.mock('../../src/nhi/auditLogger.js', () => ({
  logAgentAction: vi.fn().mockResolvedValue(undefined),
}));

import { runNormativaAgent } from '../../src/agents/normativa/agent.js';
import { logAgentAction } from '../../src/nhi/auditLogger.js';
import { NO_VERIFIED_INFO, searchCorpus } from '../../src/agents/normativa/tools.js';
import { NORMATIVA_SYSTEM_PROMPT } from '../../src/agents/normativa/prompt.js';
import { findRepealedNorms } from '../../src/legal/repealedNorms.js';

const FRAGMENTS = [
  '[Fuente 1 — codigo_civil (https://www.boe.es/x)]\nArtículo 22.1 del Código Civil.',
  '[Fuente 2 — BOE (https://www.boe.es/y)]\nRD 1004/2015, art. 11.3.',
];

const ANSWER = 'Según el Art. 22 del Código Civil, el plazo es de 10 años de residencia legal.';

const baseInput = {
  content: '¿Cuántos años de residencia necesito?',
  conversationHistory: [] as Array<{ role: 'user' | 'assistant'; content: string }>,
  userId: 'u1',
  vertical: 'nacionalidad_residencia',
};

type Sent = { content: unknown }[];
const sentMessages = (): Sent => modelInvoke.mock.calls[0]![0] as Sent;
const lastSent = (): string => String(sentMessages().at(-1)!.content);

describe('runNormativaAgent', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(searchCorpus).mockResolvedValue(FRAGMENTS);
    modelInvoke.mockResolvedValue({ content: ANSWER });
  });

  describe('búsqueda antes del modelo (SPEC 12)', () => {
    it('busca con la consulta, el usuario y la vertical', async () => {
      await runNormativaAgent(baseInput);
      const [, , query, options] = vi.mocked(searchCorpus).mock.calls[0]!;
      expect(query).toBe(baseInput.content);
      expect(options).toEqual({ userId: 'u1', vertical: 'nacionalidad_residencia' });
    });

    it('responde con una sola llamada al modelo', async () => {
      await runNormativaAgent(baseInput);
      expect(modelInvoke).toHaveBeenCalledTimes(1);
    });

    it('le pasa los fragmentos junto a la pregunta', async () => {
      await runNormativaAgent(baseInput);
      const last = lastSent();
      expect(last).toContain(`<normativa>\n${FRAGMENTS[0]}`);
      expect(last).toContain(FRAGMENTS[1]);
      expect(last.indexOf('</normativa>')).toBeLessThan(last.indexOf(baseInput.content));
    });

    it('devuelve como sources los fragmentos de la búsqueda', async () => {
      const result = await runNormativaAgent(baseInput);
      expect(result.sources).toEqual(FRAGMENTS);
    });

    it('sin fragmentos, el modelo recibe el aviso de que no hay información verificada', async () => {
      vi.mocked(searchCorpus).mockResolvedValueOnce([]);
      const result = await runNormativaAgent(baseInput);
      expect(lastSent()).toContain(`<normativa>\n${NO_VERIFIED_INFO}\n</normativa>`);
      expect(result.sources).toEqual([]);
    });
  });

  it('devuelve el texto del modelo y sus citas', async () => {
    const result = await runNormativaAgent(baseInput);
    expect(result.response).toBe(ANSWER);
    expect(result.citations.length).toBeGreaterThan(0);
  });

  it('une los bloques de texto si el modelo devuelve varios', async () => {
    modelInvoke.mockResolvedValueOnce({
      content: [
        { type: 'text', text: 'Primera parte. ' },
        { type: 'text', text: 'Segunda parte.' },
      ],
    });
    const result = await runNormativaAgent(baseInput);
    expect(result.response).toBe('Primera parte. Segunda parte.');
  });

  it('incluye el historial de la conversación', async () => {
    await runNormativaAgent({
      ...baseInput,
      content: 'Pregunta nueva',
      conversationHistory: [
        { role: 'user', content: 'Pregunta anterior' },
        { role: 'assistant', content: 'Respuesta anterior' },
      ],
    });
    const contents = sentMessages().map((m) => String(m.content));
    expect(contents).toContain('Pregunta anterior');
    expect(contents).toContain('Respuesta anterior');
    expect(lastSent()).toContain('Pregunta nueva');
  });

  it('el recordatorio del reintento no sugiere normas derogadas', async () => {
    await runNormativaAgent({
      ...baseInput,
      content: '¿Qué norma regula el CCSE?',
      forceRetryWithCitationReminder: true,
    });
    expect(lastSent()).toMatch(/normativa/);
    expect(findRepealedNorms(lastSent())).toEqual([]);
  });

  it('agrega la corrección del validador al reintento (SPEC 10)', async () => {
    await runNormativaAgent({
      ...baseInput,
      content: '¿Cuántos años necesito?',
      forceRetryWithCitationReminder: true,
      retryCorrection: '- plazo general: no son 5 años (art. 22.1 CC: 10 años).',
    });
    expect(lastSent()).toContain('¿Cuántos años necesito?');
    expect(lastSent()).toContain('no son 5 años (art. 22.1 CC: 10 años)');
  });

  it('el reintento busca con la pregunta, no con el recordatorio', async () => {
    await runNormativaAgent({ ...baseInput, forceRetryWithCitationReminder: true });
    expect(vi.mocked(searchCorpus).mock.calls[0]![2]).toBe(baseInput.content);
  });

  it('el prompt no trae datos legales de memoria ni normas derogadas', () => {
    expect(findRepealedNorms(NORMATIVA_SYSTEM_PROMPT)).toEqual([]);
    expect(NORMATIVA_SYSTEM_PROMPT).not.toMatch(/25 preguntas|45 minutos|REFERENCIA LEGAL/);
    expect(NORMATIVA_SYSTEM_PROMPT).toMatch(/<normativa>/);
    expect(NORMATIVA_SYSTEM_PROMPT).not.toMatch(/search_corpus/);
    expect(NORMATIVA_SYSTEM_PROMPT).toMatch(/no tengo ese dato verificado/);
  });

  it('registra la respuesta en el audit log con la identidad de normativa', async () => {
    await runNormativaAgent(baseInput);
    expect(logAgentAction).toHaveBeenCalledWith(
      expect.objectContaining({
        agentId: 'agent:normativa:v1',
        action: 'normativa_response',
        userId: 'u1',
        scopeUsed: 'read:rag_chunks',
      }),
    );
  });

  // SPEC 13: el modelo repite el vocabulario que recibe; la persona no sabe qué es un fragmento.
  describe('sin "fragmentos" en lo que recibe el modelo (SPEC 13)', () => {
    const allSent = () =>
      sentMessages()
        .map((m) => (typeof m.content === 'string' ? m.content : JSON.stringify(m.content)))
        .join('\n');

    it('ni en el prompt, ni en el mensaje, ni en el reintento', async () => {
      await runNormativaAgent({
        ...baseInput,
        forceRetryWithCitationReminder: true,
        retryCorrection: '- plazo general: no son 5 años (art. 22.1 CC: 10 años).',
      });
      expect(allSent()).not.toMatch(/fragmento/i);
    });

    it('ni en el aviso sin resultados, que tampoco habla del corpus', async () => {
      vi.mocked(searchCorpus).mockResolvedValueOnce([]);
      await runNormativaAgent(baseInput);
      expect(allSent()).not.toMatch(/fragmento/i);
      expect(NO_VERIFIED_INFO).not.toMatch(/corpus/i);
    });
  });
});
