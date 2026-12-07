import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { ZodTypeAny } from 'zod';

const invoke = vi.fn();
const withStructuredOutput = vi.fn((_schema: ZodTypeAny) => ({ invoke }));

vi.mock('@langchain/anthropic', () => ({
  ChatAnthropic: vi.fn().mockImplementation(() => ({ withStructuredOutput })),
}));

vi.mock('../../src/nhi/auditLogger.js', () => ({ logAgentAction: vi.fn() }));

import { triageQuery } from '../../src/agents/orchestrator/triage.js';
import type { OrchestratorInput } from '../../src/agents/orchestrator/state.js';

const baseInput: OrchestratorInput = {
  content: 'b',
  userId: 'user-1',
  vertical: 'nacionalidad',
  conversationHistory: [],
};

function systemPrompt(): string {
  const [messages] = invoke.mock.calls.at(-1)!;
  return String(messages[0].content);
}

function schema(): ZodTypeAny {
  return withStructuredOutput.mock.calls.at(-1)![0];
}

describe('triageQuery — ruta ccse', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    invoke.mockResolvedValue({ route: 'ccse', subQuery: 'b' });
  });

  it('ccse es una ruta válida del esquema', async () => {
    await triageQuery(baseInput);
    expect(schema().safeParse({ route: 'ccse', subQuery: 'b' }).success).toBe(true);
    expect(schema().safeParse({ route: 'tramites', subQuery: 'b' }).success).toBe(false);
  });

  it('devuelve la ruta ccse que elige el modelo', async () => {
    const result = await triageQuery({ ...baseInput, hasActiveCcseAttempt: true });
    expect(result).toEqual({ route: 'ccse', subQuery: 'b' });
  });

  it('con un intento abierto, el system prompt lo indica', async () => {
    await triageQuery({ ...baseInput, hasActiveCcseAttempt: true });
    expect(systemPrompt()).toContain('El usuario tiene un simulacro CCSE abierto');
  });

  it('sin intento abierto (o sin flag), el system prompt lo indica', async () => {
    await triageQuery({ ...baseInput, hasActiveCcseAttempt: false });
    expect(systemPrompt()).toContain('El usuario no tiene ningún simulacro CCSE abierto');

    await triageQuery(baseInput);
    expect(systemPrompt()).toContain('El usuario no tiene ningún simulacro CCSE abierto');
  });

  it('el flag va en el system prompt, no en el mensaje del usuario', async () => {
    await triageQuery({ ...baseInput, hasActiveCcseAttempt: true });
    const [messages] = invoke.mock.calls.at(-1)!;
    expect(String(messages[1].content)).not.toContain('simulacro CCSE abierto');
  });

  it('el prompt incluye el límite: preguntar qué es el CCSE sigue siendo normativa', async () => {
    await triageQuery(baseInput);
    expect(systemPrompt()).toMatch(/"¿Qué es el CCSE\?"[^\n]*normativa/);
  });
});

describe('triageQuery — respuesta a la pregunta de seguimiento de eligibility', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    invoke.mockResolvedValue({ route: 'eligibility', subQuery: 'no, ninguno' });
  });

  it('el prompt manda a eligibility la respuesta a los supuestos del art. 22.2', async () => {
    await triageQuery({ ...baseInput, content: 'no, ninguno' });
    expect(systemPrompt()).toMatch(/supuestos del art\. 22\.2[^\n]*→ eligibility/);
  });

  it('el prompt incluye ejemplos de respuestas cortas', async () => {
    await triageQuery({ ...baseInput, content: 'no, ninguno' });
    expect(systemPrompt()).toContain('"no, ninguno"');
    expect(systemPrompt()).toContain('"sí, estoy casado con una española"');
  });
});
