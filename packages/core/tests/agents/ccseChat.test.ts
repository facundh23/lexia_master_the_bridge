import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../../src/agents/ccse/agent.js', () => ({
  getActiveCcseAttempt: vi.fn(),
  startCcseAttempt: vi.fn(),
  answerCcseQuestion: vi.fn(),
  abandonCcseAttempt: vi.fn(),
}));

vi.mock('@langchain/langgraph/prebuilt', () => ({
  createReactAgent: vi.fn().mockReturnValue({
    invoke: vi.fn().mockResolvedValue({
      messages: [{ content: 'Seguimos cuando quieras con el simulacro.' }],
    }),
  }),
}));

vi.mock('@langchain/anthropic', () => ({
  ChatAnthropic: vi.fn().mockImplementation(() => ({})),
}));

vi.mock('../../src/nhi/auditLogger.js', () => ({ logAgentAction: vi.fn() }));

import { createReactAgent } from '@langchain/langgraph/prebuilt';
import { logAgentAction } from '../../src/nhi/auditLogger.js';
import {
  getActiveCcseAttempt,
  startCcseAttempt,
  answerCcseQuestion,
  abandonCcseAttempt,
} from '../../src/agents/ccse/agent.js';
import {
  createCcseTools,
  parseOptionLetter,
  runCcseAgent,
} from '../../src/agents/ccse/chatAgent.js';

const QUESTION = {
  questionId: 'q-3',
  position: 2,
  questionText: '¿En qué año se aprobó la Constitución Española?',
  options: ['1975', '1977', '1978', '1980'],
};

const ACTIVE = { attemptId: 'att-1', total: 25, answered: 2, correct: 1, nextQuestion: QUESTION };

function toolByName(name: string) {
  const tool = createCcseTools('user-1').find((t) => t.name === name);
  if (!tool) throw new Error(`tool ${name} no existe`);
  return tool;
}

async function call(name: string, args: Record<string, unknown> = {}) {
  return JSON.parse(String(await toolByName(name).invoke(args)));
}

describe('createCcseTools', () => {
  beforeEach(() => vi.clearAllMocks());

  it('expone las cuatro tools del spec', () => {
    expect(
      createCcseTools('user-1')
        .map((t) => t.name)
        .sort(),
    ).toEqual([
      'abandon_ccse_attempt',
      'answer_ccse_question',
      'get_active_ccse_attempt',
      'start_ccse_quiz',
    ]);
  });

  it('ninguna tool deja que el LLM elija el userId o el attemptId', () => {
    for (const tool of createCcseTools('user-1')) {
      const shape = Object.keys((tool.schema as { shape?: object }).shape ?? {});
      expect(shape).not.toContain('userId');
      expect(shape).not.toContain('attemptId');
    }
  });

  it('start_ccse_quiz inicia un intento de 25 preguntas del usuario del request', async () => {
    vi.mocked(startCcseAttempt).mockResolvedValue({
      ok: true,
      attempt: { ...ACTIVE, answered: 0, correct: 0, nextQuestion: { ...QUESTION, position: 0 } },
    });

    const out = await call('start_ccse_quiz');
    expect(startCcseAttempt).toHaveBeenCalledWith('user-1', 25);
    expect(out.status).toBe('started');
    expect(out.display).toContain('Pregunta 1 de 25');
    expect(out.display).toContain('a) 1975');
    expect(out.display).toContain('d) 1980');
  });

  it('start_ccse_quiz devuelve ACTIVE_ATTEMPT_EXISTS con el progreso, sin crear otro', async () => {
    vi.mocked(startCcseAttempt).mockResolvedValue({
      ok: false,
      error: 'ACTIVE_ATTEMPT_EXISTS',
      active: ACTIVE,
    });

    const out = await call('start_ccse_quiz');
    expect(out.error).toBe('ACTIVE_ATTEMPT_EXISTS');
    expect(out.progress).toEqual({ answered: 2, total: 25 });
    expect(out.progressText).toBe('Llevas 2 de 25 preguntas respondidas (1 correcta).');
  });

  it('answer_ccse_question traduce la letra a índice en código, no en el LLM', async () => {
    vi.mocked(getActiveCcseAttempt).mockResolvedValue(ACTIVE);
    vi.mocked(answerCcseQuestion).mockResolvedValue({
      ok: true,
      isCorrect: true,
      selectedOption: 2,
      correctOption: 2,
      correctOptionText: '1978',
      source: 'Manual CCSE, Bloque 1',
      progress: { answered: 3, total: 25, correct: 2 },
      nextQuestion: { ...QUESTION, questionId: 'q-4', position: 3, questionText: 'Siguiente' },
      finished: null,
    });

    const out = await call('answer_ccse_question', { questionNumber: 3, option: 'c' });
    expect(answerCcseQuestion).toHaveBeenCalledWith('user-1', 'q-3', 2);
    expect(out).toMatchObject({
      isCorrect: true,
      recordedAnswer: 'c) 1978',
      correctAnswer: 'c) 1978',
      source: 'Manual CCSE, Bloque 1',
    });
    expect(out.nextDisplay).toContain('Pregunta 4 de 25');
  });

  it('answer_ccse_question rechaza una respuesta a una pregunta que no es la pendiente', async () => {
    vi.mocked(getActiveCcseAttempt).mockResolvedValue(ACTIVE);

    const out = await call('answer_ccse_question', { questionNumber: 2, option: 'a' });
    expect(out.error).toBe('NOT_CURRENT_QUESTION');
    expect(out.currentQuestionNumber).toBe(3);
    expect(answerCcseQuestion).not.toHaveBeenCalled();
  });

  it('answer_ccse_question sin intento abierto devuelve NO_ACTIVE_ATTEMPT', async () => {
    vi.mocked(getActiveCcseAttempt).mockResolvedValue(null);

    const out = await call('answer_ccse_question', { questionNumber: 1, option: 'a' });
    expect(out.error).toBe('NO_ACTIVE_ATTEMPT');
    expect(answerCcseQuestion).not.toHaveBeenCalled();
  });

  it('al responder la última pregunta devuelve el resultado final', async () => {
    vi.mocked(getActiveCcseAttempt).mockResolvedValue({
      ...ACTIVE,
      answered: 24,
      nextQuestion: { ...QUESTION, position: 24 },
    });
    vi.mocked(answerCcseQuestion).mockResolvedValue({
      ok: true,
      isCorrect: false,
      selectedOption: 0,
      correctOption: 2,
      correctOptionText: '1978',
      source: null,
      progress: { answered: 25, total: 25, correct: 16 },
      nextQuestion: null,
      finished: { score: 16, maxScore: 25, passed: true },
    });

    const out = await call('answer_ccse_question', { questionNumber: 25, option: 'a' });
    expect(out.finished).toEqual({
      score: 16,
      maxScore: 25,
      percent: 64,
      passed: true,
      resultText: 'Resultado: 16 de 25 aciertos (64%). APROBADO.',
    });
    expect(out.nextDisplay).toBeNull();
    expect(out.source).toBeNull();
  });

  it('abandon_ccse_attempt abandona el intento del usuario del request', async () => {
    vi.mocked(abandonCcseAttempt).mockResolvedValue({ ok: true, attemptId: 'att-1' });

    const out = await call('abandon_ccse_attempt');
    expect(abandonCcseAttempt).toHaveBeenCalledWith('user-1');
    expect(out.status).toBe('abandoned');
  });
});

describe('runCcseAgent', () => {
  beforeEach(() => vi.clearAllMocks());

  function systemPrompt(): string {
    const agent = vi.mocked(createReactAgent).mock.results.at(-1)!.value;
    const { messages } = agent.invoke.mock.calls.at(-1)![0];
    return String(messages[0].content);
  }

  it('inyecta en el system prompt la pregunta pendiente del intento activo', async () => {
    vi.mocked(getActiveCcseAttempt).mockResolvedValue(ACTIVE);

    const result = await runCcseAgent({
      content: 'sigamos',
      userId: 'user-1',
      conversationHistory: [],
    });
    expect(result.response).toBe('Seguimos cuando quieras con el simulacro.');
    expect(systemPrompt()).toContain('Pregunta 3 de 25');
    expect(systemPrompt()).toContain('a) 1975');
    expect(systemPrompt()).toContain('Llevas 2 de 25 preguntas respondidas (1 correcta).');
  });

  it('indica en el system prompt que no hay intento abierto', async () => {
    vi.mocked(getActiveCcseAttempt).mockResolvedValue(null);

    await runCcseAgent({ content: 'quiero practicar', userId: 'user-1', conversationHistory: [] });
    expect(systemPrompt()).toContain('No hay ningún simulacro abierto');
  });

  function mockAgentMessages(messages: unknown[]) {
    vi.mocked(createReactAgent).mockReturnValueOnce({
      invoke: vi.fn().mockResolvedValue({ messages }),
    } as any);
  }

  const ANSWER_OUTPUT = {
    isCorrect: true,
    recordedAnswer: 'c) 1978',
    correctAnswer: 'c) 1978',
    source: null,
    progress: { answered: 3, total: 25, correct: 2 },
    nextDisplay: null,
    finished: null,
  };

  it('deja pasar una corrección que sale de answer_ccse_question en este turno', async () => {
    vi.mocked(getActiveCcseAttempt).mockResolvedValue(ACTIVE);
    const text = '✅ ¡Correcto!\nTu respuesta: c) 1978\nRespuesta correcta: c) 1978';
    mockAgentMessages([
      { content: 'la tercera' },
      { content: '', tool_calls: [{ id: 't1', name: 'answer_ccse_question', args: {} }] },
      { content: JSON.stringify(ANSWER_OUTPUT), name: 'answer_ccse_question', tool_call_id: 't1' },
      { content: text },
    ]);

    const result = await runCcseAgent({
      content: 'la tercera',
      userId: 'user-1',
      conversationHistory: [],
    });
    expect(result.response).toBe(text);
  });

  it('reemplaza una corrección inventada por una respuesta determinista y lo registra', async () => {
    vi.mocked(getActiveCcseAttempt).mockResolvedValue(ACTIVE);
    mockAgentMessages([{ content: 'la tercera' }, { content: '✅ ¡Correcto! Muy bien.' }]);

    const result = await runCcseAgent({
      content: 'la tercera',
      userId: 'user-1',
      conversationHistory: [],
    });
    expect(result.response).not.toContain('✅');
    expect(result.response).toContain('No llegué a registrar tu respuesta');
    expect(result.response).toContain('Pregunta 3 de 25');
    expect(logAgentAction).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'ccse_response_rejected',
        scopeUsed: 'read:ccse_bank',
        details: { reason: 'correction_without_tool' },
      }),
    );
  });

  it('ignora las tool outputs de turnos anteriores del historial', async () => {
    vi.mocked(getActiveCcseAttempt).mockResolvedValue(ACTIVE);
    const text = '✅ ¡Correcto!\nTu respuesta: c) 1978\nRespuesta correcta: c) 1978';
    // El agente recibe system + historial (2) + mensaje actual = 4 mensajes de entrada.
    // Una tool output dentro de esos 4 no cuenta como llamada de este turno.
    mockAgentMessages([
      { content: 'system' },
      { content: 'hola' },
      { content: JSON.stringify(ANSWER_OUTPUT), name: 'answer_ccse_question', tool_call_id: 'old' },
      { content: 'la tercera' },
      { content: text },
    ]);

    const result = await runCcseAgent({
      content: 'la tercera',
      userId: 'user-1',
      conversationHistory: [
        { role: 'user', content: 'hola' },
        { role: 'assistant', content: 'hola' },
      ],
    });
    expect(result.response).not.toBe(text);
  });
});

describe('parseOptionLetter', () => {
  it.each([
    ['c', 'c'],
    ['C', 'c'],
    [' c) ', 'c'],
    ['c.', 'c'],
    ['"c"', 'c'],
    ['la c', 'c'],
    ['opción b', 'b'],
    ['Opcion A', 'a'],
  ])('%j es la letra %s', (input, letter) => {
    expect(parseOptionLetter(input)).toBe(letter);
  });

  it.each(['la segunda', 'El Teide', 'c, creo', 'e', '¿cuál era?', 'abc', ''])(
    '%j no es una letra suelta',
    (input) => {
      expect(parseOptionLetter(input)).toBeNull();
    },
  );
});

describe('runCcseAgent — atajo para una letra suelta', () => {
  beforeEach(() => vi.clearAllMocks());

  const ANSWERED = {
    ok: true as const,
    isCorrect: true,
    selectedOption: 2,
    correctOption: 2,
    correctOptionText: '1978',
    source: 'Manual CCSE, Bloque 1',
    progress: { answered: 3, total: 25, correct: 2 },
    nextQuestion: { ...QUESTION, questionId: 'q-4', position: 3, questionText: 'Siguiente' },
    finished: null,
  };

  it('con un intento abierto, registra la letra en código sin llamar al LLM', async () => {
    vi.mocked(getActiveCcseAttempt).mockResolvedValue(ACTIVE);
    vi.mocked(answerCcseQuestion).mockResolvedValue(ANSWERED);

    const result = await runCcseAgent({ content: 'C', userId: 'user-1', conversationHistory: [] });

    expect(answerCcseQuestion).toHaveBeenCalledWith('user-1', 'q-3', 2);
    expect(createReactAgent).not.toHaveBeenCalled();
    expect(result.response).toContain('✅ ¡Correcto!');
    expect(result.response).toContain('Tu respuesta: c) 1978');
    expect(result.response).toContain('Respuesta correcta: c) 1978');
    expect(result.response).toContain('Fuente: Manual CCSE, Bloque 1');
    expect(result.response).toContain('Pregunta 4 de 25');
    expect(logAgentAction).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'ccse_chat_response',
        details: { hadActiveAttempt: true, fastPath: true },
      }),
    );
  });

  it('al responder la última pregunta muestra el resultado final', async () => {
    vi.mocked(getActiveCcseAttempt).mockResolvedValue({
      ...ACTIVE,
      answered: 24,
      nextQuestion: { ...QUESTION, position: 24 },
    });
    vi.mocked(answerCcseQuestion).mockResolvedValue({
      ...ANSWERED,
      progress: { answered: 25, total: 25, correct: 16 },
      nextQuestion: null,
      finished: { score: 16, maxScore: 25, passed: true },
    });

    const result = await runCcseAgent({ content: 'c', userId: 'user-1', conversationHistory: [] });
    expect(result.response).toContain('Resultado: 16 de 25 aciertos (64%). APROBADO.');
  });

  it('sin intento abierto, una letra va al LLM', async () => {
    vi.mocked(getActiveCcseAttempt).mockResolvedValue(null);
    await runCcseAgent({ content: 'c', userId: 'user-1', conversationHistory: [] });
    expect(answerCcseQuestion).not.toHaveBeenCalled();
    expect(createReactAgent).toHaveBeenCalled();
  });

  it('una respuesta libre va al LLM', async () => {
    vi.mocked(getActiveCcseAttempt).mockResolvedValue(ACTIVE);
    await runCcseAgent({ content: 'la tercera', userId: 'user-1', conversationHistory: [] });
    expect(answerCcseQuestion).not.toHaveBeenCalled();
    expect(createReactAgent).toHaveBeenCalled();
  });

  it('si el registro falla (otra pestaña respondió antes), cae al LLM', async () => {
    vi.mocked(getActiveCcseAttempt).mockResolvedValue(ACTIVE);
    vi.mocked(answerCcseQuestion).mockResolvedValue({
      ok: false,
      error: 'NOT_CURRENT_QUESTION',
    } as any);

    await runCcseAgent({ content: 'c', userId: 'user-1', conversationHistory: [] });
    expect(createReactAgent).toHaveBeenCalled();
  });
});
