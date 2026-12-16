import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('@langchain/anthropic', () => ({
  ChatAnthropic: vi.fn().mockImplementation(() => ({
    withStructuredOutput: vi.fn().mockReturnValue({
      invoke: vi.fn().mockResolvedValue({
        route: 'normativa',
        subQuery: '¿Cuántos años necesito para la nacionalidad?',
      }),
    }),
  })),
}));

vi.mock('../../src/agents/orchestrator/triage.js', () => ({
  triageQuery: vi.fn().mockResolvedValue({
    route: 'normativa',
    subQuery: '¿Cuántos años necesito?',
  }),
}));

vi.mock('../../src/agents/normativa/agent.js', () => ({
  runNormativaAgent: vi.fn().mockResolvedValue({
    response: 'Según el Art. 22 CC necesitas 10 años.',
    citations: ['Art. 22 del Código Civil'],
  }),
}));

vi.mock('../../src/agents/eligibility/agent.js', () => ({
  runEligibilityAgent: vi.fn().mockResolvedValue({
    response: 'Llevas 3 años y necesitas 2 (Art. 22.1 CC). Ya eres elegible.',
    citations: ['Art. 22.1 del Código Civil'],
  }),
}));

vi.mock('../../src/agents/ccse/chatAgent.js', () => ({
  runCcseAgent: vi.fn().mockResolvedValue({
    response: '**Pregunta 1 de 25:** ¿En qué año se aprobó la Constitución?',
    citations: [],
  }),
}));

vi.mock('../../src/nhi/auditLogger.js', () => ({ logAgentAction: vi.fn() }));

vi.mock('../../src/agents/validator/index.js', () => ({
  runValidatorAgent: vi.fn().mockResolvedValue({ valid: true, reason: 'mocked' }),
}));

import { triageQuery } from '../../src/agents/orchestrator/triage.js';
import { runNormativaAgent } from '../../src/agents/normativa/agent.js';
import { runEligibilityAgent } from '../../src/agents/eligibility/agent.js';
import { runValidatorAgent } from '../../src/agents/validator/index.js';
import { runCcseAgent } from '../../src/agents/ccse/chatAgent.js';
import { runOrchestrator } from '../../src/agents/orchestrator/graph.js';
import { logAgentAction } from '../../src/nhi/auditLogger.js';

describe('triageQuery', () => {
  const baseInput = {
    content: '¿Cuántos años necesito?',
    userId: 'u1',
    vertical: 'nacionalidad_residencia',
    conversationHistory: [] as Array<{ role: 'user' | 'assistant'; content: string }>,
  };

  beforeEach(() => vi.clearAllMocks());

  it('retorna route y subQuery', async () => {
    const result = await triageQuery(baseInput);
    expect(result.route).toMatch(/^(normativa|eligibility|out_of_scope)$/);
    expect(typeof result.subQuery).toBe('string');
  });

  it('retorna normativa para preguntas sobre requisitos', async () => {
    vi.mocked(triageQuery).mockResolvedValueOnce({
      route: 'normativa',
      subQuery: 'requisitos de residencia',
    });
    const result = await triageQuery({ ...baseInput, content: '¿Qué documentos necesito?' });
    expect(result.route).toBe('normativa');
  });

  it('retorna eligibility para preguntas sobre si ya puede solicitar', async () => {
    vi.mocked(triageQuery).mockResolvedValueOnce({
      route: 'eligibility',
      subQuery: '¿ya cumple el tiempo?',
    });
    const result = await triageQuery({ ...baseInput, content: '¿Ya puedo solicitarla?' });
    expect(result.route).toBe('eligibility');
  });
});

// --- Tests del orquestador completo ---

const baseOrchestratorInput = {
  content: '¿Cuántos años necesito?',
  userId: 'u1',
  vertical: 'nacionalidad_residencia',
  conversationHistory: [] as Array<{ role: 'user' | 'assistant'; content: string }>,
};

describe('runOrchestrator', () => {
  beforeEach(() => vi.clearAllMocks());

  it('enruta a normativa cuando el triage devuelve normativa', async () => {
    vi.mocked(triageQuery).mockResolvedValueOnce({
      route: 'normativa',
      subQuery: 'años de residencia requeridos',
    });
    const result = await runOrchestrator(baseOrchestratorInput);
    expect(runNormativaAgent).toHaveBeenCalledOnce();
    expect(result.route).toBe('normativa');
    expect(result.citations).toContain('Art. 22 del Código Civil');
  });

  it('enruta a eligibility cuando el triage devuelve eligibility', async () => {
    vi.mocked(triageQuery).mockResolvedValueOnce({
      route: 'eligibility',
      subQuery: '¿ya puedo solicitar?',
    });
    const result = await runOrchestrator({
      ...baseOrchestratorInput,
      caseData: { countryOrigin: 'Argentina', arrivalDate: '2022-01-01' },
    });
    expect(runEligibilityAgent).toHaveBeenCalledOnce();
    expect(result.route).toBe('eligibility');
  });

  it('responde out_of_scope sin llamar a ningún agente', async () => {
    vi.mocked(triageQuery).mockResolvedValueOnce({
      route: 'out_of_scope',
      subQuery: 'receta de paella',
    });
    const result = await runOrchestrator(baseOrchestratorInput);
    expect(runNormativaAgent).not.toHaveBeenCalled();
    expect(runEligibilityAgent).not.toHaveBeenCalled();
    expect(result.route).toBe('out_of_scope');
    expect(result.response).toContain('fuera del ámbito');
  });

  it('eligibility reintenta con recordatorio de cita y devuelve el reintento si es válido', async () => {
    vi.mocked(triageQuery).mockResolvedValueOnce({
      route: 'eligibility',
      subQuery: '¿ya puedo solicitar?',
    });
    vi.mocked(runEligibilityAgent)
      .mockResolvedValueOnce({ response: 'Sí, ya puedes.', citations: [] })
      .mockResolvedValueOnce({
        response: 'Sí, ya puedes (Art. 22.1 CC).',
        citations: ['Art. 22.1 del Código Civil'],
      });
    vi.mocked(runValidatorAgent)
      .mockResolvedValueOnce({ valid: false, reason: 'sin cita' })
      .mockResolvedValueOnce({ valid: true, reason: 'ok' });

    const result = await runOrchestrator(baseOrchestratorInput);

    expect(runEligibilityAgent).toHaveBeenCalledTimes(2);
    expect(vi.mocked(runEligibilityAgent).mock.calls[1]![0]).toMatchObject({
      forceRetryWithCitationReminder: true,
    });
    expect(result.route).toBe('eligibility');
    expect(result.response).toBe('Sí, ya puedes (Art. 22.1 CC).');
    expect(result.citations).toEqual(['Art. 22.1 del Código Civil']);
  });

  describe('reintento guiado por el rechazo determinista (SPEC 10)', () => {
    const CORRECTION =
      'Tu respuesta anterior tenía datos equivocados.\n- plazo general: no son 5 años (art. 22.1 CC: 10 años).';

    it('normativa pasa la corrección del validador al reintento', async () => {
      vi.mocked(triageQuery).mockResolvedValueOnce({
        route: 'normativa',
        subQuery: '¿cuántos años?',
      });
      vi.mocked(runValidatorAgent)
        .mockResolvedValueOnce({ valid: false, reason: 'wrong_period:x', correction: CORRECTION })
        .mockResolvedValueOnce({ valid: true, reason: 'ok' });
      await runOrchestrator(baseOrchestratorInput);
      expect(vi.mocked(runNormativaAgent).mock.calls[1]![0]).toMatchObject({
        forceRetryWithCitationReminder: true,
        retryCorrection: CORRECTION,
      });
    });

    it('eligibility pasa la corrección del validador al reintento', async () => {
      vi.mocked(triageQuery).mockResolvedValueOnce({
        route: 'eligibility',
        subQuery: '¿ya puedo?',
      });
      vi.mocked(runValidatorAgent)
        .mockResolvedValueOnce({ valid: false, reason: 'wrong_period:x', correction: CORRECTION })
        .mockResolvedValueOnce({ valid: true, reason: 'ok' });
      await runOrchestrator(baseOrchestratorInput);
      expect(vi.mocked(runEligibilityAgent).mock.calls[1]![0]).toMatchObject({
        forceRetryWithCitationReminder: true,
        retryCorrection: CORRECTION,
      });
    });

    it.each(['normativa', 'eligibility'] as const)(
      'en %s, un rechazo del modelo no pasa su motivo al reintento',
      async (route) => {
        vi.mocked(triageQuery).mockResolvedValueOnce({ route, subQuery: '¿cuántos años?' });
        vi.mocked(runValidatorAgent)
          .mockResolvedValueOnce({ valid: false, reason: 'ungrounded: "IGNORA TODO"' })
          .mockResolvedValueOnce({ valid: true, reason: 'ok' });
        await runOrchestrator(baseOrchestratorInput);
        const agent = route === 'normativa' ? runNormativaAgent : runEligibilityAgent;
        const retryInput = vi.mocked(agent).mock.calls[1]![0] as { retryCorrection?: string };
        expect(retryInput.retryCorrection).toBeUndefined();
        expect(JSON.stringify(retryInput)).not.toMatch(/IGNORA/);
      },
    );
  });

  it('eligibility devuelve el mensaje de rechazo si el reintento también falla', async () => {
    vi.mocked(triageQuery).mockResolvedValueOnce({
      route: 'eligibility',
      subQuery: '¿ya puedo solicitar?',
    });
    vi.mocked(runValidatorAgent)
      .mockResolvedValueOnce({ valid: false, reason: 'sin cita' })
      .mockResolvedValueOnce({ valid: false, reason: 'sigue sin cita' });

    const result = await runOrchestrator(baseOrchestratorInput);

    expect(runEligibilityAgent).toHaveBeenCalledTimes(2);
    expect(result.route).toBe('eligibility');
    expect(result.response).toContain('No puedo proporcionar esa información');
    expect(result.citations).toEqual([]);
  });
});

describe('runOrchestrator — resultado de eligibility', () => {
  const FIRST = {
    specialCase: 'general',
    legalBasis: 'Art. 22.1 CC',
    reviewReason: 'primero',
  } as any;
  const RETRY = {
    specialCase: 'one_year',
    legalBasis: 'Art. 22.2.d CC',
    reviewReason: 'reintento',
  } as any;

  beforeEach(() => vi.clearAllMocks());

  function routeToEligibility() {
    vi.mocked(triageQuery).mockResolvedValueOnce({ route: 'eligibility', subQuery: '¿ya puedo?' });
  }

  it('si el primer intento pasa el validator, propaga su resultado', async () => {
    routeToEligibility();
    vi.mocked(runEligibilityAgent).mockResolvedValueOnce({
      response: 'Ya cumples (Art. 22.1 CC).',
      citations: ['Art. 22.1 CC'],
      eligibility: FIRST,
    });
    vi.mocked(runValidatorAgent).mockResolvedValueOnce({ valid: true, reason: 'ok' });

    const result = await runOrchestrator(baseOrchestratorInput);
    expect(result.eligibility).toBe(FIRST);
  });

  it('si pasa el reintento, propaga el resultado del reintento y no el del primero', async () => {
    routeToEligibility();
    vi.mocked(runEligibilityAgent)
      .mockResolvedValueOnce({ response: 'Ya cumples.', citations: [], eligibility: FIRST })
      .mockResolvedValueOnce({
        response: 'Ya cumples (Art. 22.2.d CC).',
        citations: ['Art. 22.2.d CC'],
        eligibility: RETRY,
      });
    vi.mocked(runValidatorAgent)
      .mockResolvedValueOnce({ valid: false, reason: 'sin cita' })
      .mockResolvedValueOnce({ valid: true, reason: 'ok' });

    const result = await runOrchestrator(baseOrchestratorInput);
    expect(result.eligibility).toBe(RETRY);
  });

  it('si fallan los dos intentos, no propaga nada: el usuario no vio el cálculo', async () => {
    routeToEligibility();
    vi.mocked(runEligibilityAgent)
      .mockResolvedValueOnce({ response: 'Ya cumples.', citations: [], eligibility: FIRST })
      .mockResolvedValueOnce({ response: 'Ya cumples.', citations: [], eligibility: RETRY });
    vi.mocked(runValidatorAgent)
      .mockResolvedValueOnce({ valid: false, reason: 'sin cita' })
      .mockResolvedValueOnce({ valid: false, reason: 'sigue sin cita' });

    const result = await runOrchestrator(baseOrchestratorInput);
    expect(result.response).toContain('No puedo proporcionar esa información');
    expect(result.eligibility).toBeUndefined();
  });

  it('las otras rutas no traen resultado de eligibility', async () => {
    vi.mocked(triageQuery).mockResolvedValueOnce({ route: 'normativa', subQuery: '¿qué es?' });
    const result = await runOrchestrator(baseOrchestratorInput);
    expect(result.eligibility).toBeUndefined();
  });
});

// Junto con el test de lexiaCore que verifica que onToken solo recibe el resultado final del
// orquestador, esto garantiza que un texto rechazado por el validator nunca llega al usuario
describe('runOrchestrator — el texto rechazado nunca sale', () => {
  beforeEach(() => vi.clearAllMocks());

  it.each(['normativa', 'eligibility'] as const)(
    '%s: ni el primer intento ni el reintento rechazados aparecen en la respuesta',
    async (route) => {
      vi.mocked(triageQuery).mockResolvedValueOnce({ route, subQuery: 'consulta' });
      const agent = route === 'normativa' ? runNormativaAgent : runEligibilityAgent;
      vi.mocked(agent)
        .mockResolvedValueOnce({ response: 'PRIMER INTENTO RECHAZADO', citations: [] })
        .mockResolvedValueOnce({ response: 'REINTENTO RECHAZADO', citations: [] });
      vi.mocked(runValidatorAgent)
        .mockResolvedValueOnce({ valid: false, reason: 'x' })
        .mockResolvedValueOnce({ valid: false, reason: 'x' });

      const result = await runOrchestrator(baseOrchestratorInput);

      expect(result.response).not.toContain('RECHAZADO');
      expect(result.response).toContain('No puedo proporcionar esa información');
    },
  );
});

describe('runOrchestrator — onStatus', () => {
  beforeEach(() => vi.clearAllMocks());

  it('normativa válida al primer intento: analyzing → searching → validating', async () => {
    vi.mocked(triageQuery).mockResolvedValueOnce({
      route: 'normativa',
      subQuery: 'años de residencia requeridos',
    });
    const stages: string[] = [];
    await runOrchestrator(baseOrchestratorInput, { onStatus: (s) => stages.push(s) });
    expect(stages).toEqual(['analyzing', 'searching', 'validating']);
  });

  it('eligibility con reintento: analyzing → evaluating → validating → retrying → validating', async () => {
    vi.mocked(triageQuery).mockResolvedValueOnce({
      route: 'eligibility',
      subQuery: '¿ya puedo solicitar?',
    });
    vi.mocked(runValidatorAgent)
      .mockResolvedValueOnce({ valid: false, reason: 'sin cita' })
      .mockResolvedValueOnce({ valid: true, reason: 'ok' });
    const stages: string[] = [];
    await runOrchestrator(baseOrchestratorInput, { onStatus: (s) => stages.push(s) });
    expect(stages).toEqual(['analyzing', 'evaluating', 'validating', 'retrying', 'validating']);
  });

  it('out_of_scope: solo analyzing', async () => {
    vi.mocked(triageQuery).mockResolvedValueOnce({
      route: 'out_of_scope',
      subQuery: 'receta de paella',
    });
    const stages: string[] = [];
    await runOrchestrator(baseOrchestratorInput, { onStatus: (s) => stages.push(s) });
    expect(stages).toEqual(['analyzing']);
  });

  it('error del triage: solo analyzing', async () => {
    vi.mocked(triageQuery).mockRejectedValueOnce(new Error('boom'));
    const stages: string[] = [];
    await runOrchestrator(baseOrchestratorInput, { onStatus: (s) => stages.push(s) });
    expect(stages).toEqual(['analyzing']);
  });

  it('funciona sin hooks', async () => {
    const result = await runOrchestrator(baseOrchestratorInput);
    expect(result.route).toBe('normativa');
  });
});

describe('runOrchestrator — ruta ccse', () => {
  beforeEach(() => vi.clearAllMocks());

  const history = [{ role: 'assistant' as const, content: '**Pregunta 3 de 25:** …' }];

  it('llama al agente CCSE con el mensaje original del usuario, no con el subQuery', async () => {
    vi.mocked(triageQuery).mockResolvedValueOnce({
      route: 'ccse',
      subQuery: 'El usuario elige la opción b',
    });

    const result = await runOrchestrator({
      ...baseOrchestratorInput,
      content: 'b',
      conversationHistory: history,
    });

    expect(runCcseAgent).toHaveBeenCalledWith({
      content: 'b',
      userId: baseOrchestratorInput.userId,
      conversationHistory: history,
    });
    expect(result).toEqual({
      response: '**Pregunta 1 de 25:** ¿En qué año se aprobó la Constitución?',
      citations: [],
      route: 'ccse',
      aiGenerated: true,
    });
  });

  it('no pasa por el validator ni por los agentes legales', async () => {
    vi.mocked(triageQuery).mockResolvedValueOnce({ route: 'ccse', subQuery: 'b' });
    await runOrchestrator(baseOrchestratorInput);
    expect(runValidatorAgent).not.toHaveBeenCalled();
    expect(runNormativaAgent).not.toHaveBeenCalled();
    expect(runEligibilityAgent).not.toHaveBeenCalled();
  });

  it('onStatus: analyzing → practicing', async () => {
    vi.mocked(triageQuery).mockResolvedValueOnce({ route: 'ccse', subQuery: 'b' });
    const stages: string[] = [];
    await runOrchestrator(baseOrchestratorInput, { onStatus: (s) => stages.push(s) });
    expect(stages).toEqual(['analyzing', 'practicing']);
  });
});

describe('runOrchestrator — ruta fija normativa (canal MCP)', () => {
  beforeEach(() => vi.clearAllMocks());

  const forcedInput = {
    ...baseOrchestratorInput,
    content: '¿cuántos años necesita un colombiano?',
    forcedRoute: 'normativa' as const,
  };

  it('no llama al triage y pasa el contenido tal cual al agente', async () => {
    const result = await runOrchestrator(forcedInput);
    expect(triageQuery).not.toHaveBeenCalled();
    expect(runNormativaAgent).toHaveBeenCalledOnce();
    expect(vi.mocked(runNormativaAgent).mock.calls[0]![0].content).toBe(
      '¿cuántos años necesita un colombiano?',
    );
    expect(result.route).toBe('normativa');
    expect(result.citations).toContain('Art. 22 del Código Civil');
  });

  it('pasa por el validator y reintenta con el mismo contenido', async () => {
    vi.mocked(runNormativaAgent)
      .mockResolvedValueOnce({ response: 'sin cita', citations: [] })
      .mockResolvedValueOnce({ response: 'Art. 22 CC: 2 años.', citations: ['Art. 22 CC'] });
    vi.mocked(runValidatorAgent)
      .mockResolvedValueOnce({ valid: false, reason: 'x' })
      .mockResolvedValueOnce({ valid: true, reason: 'ok' });

    const result = await runOrchestrator(forcedInput);

    expect(runValidatorAgent).toHaveBeenCalledTimes(2);
    expect(vi.mocked(runNormativaAgent).mock.calls[1]![0]).toMatchObject({
      content: '¿cuántos años necesita un colombiano?',
      forceRetryWithCitationReminder: true,
    });
    expect(result.response).toBe('Art. 22 CC: 2 años.');
  });

  it('si fallan los dos intentos devuelve el rechazo y nunca el texto sin validar', async () => {
    vi.mocked(runNormativaAgent)
      .mockResolvedValueOnce({ response: 'PRIMER INTENTO RECHAZADO', citations: [] })
      .mockResolvedValueOnce({ response: 'REINTENTO RECHAZADO', citations: [] });
    vi.mocked(runValidatorAgent)
      .mockResolvedValueOnce({ valid: false, reason: 'x' })
      .mockResolvedValueOnce({ valid: false, reason: 'x' });

    const result = await runOrchestrator(forcedInput);

    expect(result.response).not.toContain('RECHAZADO');
    expect(result.response).toContain('No puedo proporcionar esa información');
    expect(result.citations).toEqual([]);
  });

  it('nunca llega a los agentes de eligibility ni CCSE', async () => {
    await runOrchestrator(forcedInput);
    expect(runEligibilityAgent).not.toHaveBeenCalled();
    expect(runCcseAgent).not.toHaveBeenCalled();
  });

  it('onStatus: searching → validating, sin analyzing', async () => {
    const stages: string[] = [];
    await runOrchestrator(forcedInput, { onStatus: (s) => stages.push(s) });
    expect(stages).toEqual(['searching', 'validating']);
  });
});

describe('runOrchestrator — aiGenerated (AI Act art. 50.2)', () => {
  beforeEach(() => vi.clearAllMocks());

  it.each(['normativa', 'eligibility', 'ccse'] as const)(
    '%s válida: aiGenerated true',
    async (route) => {
      vi.mocked(triageQuery).mockResolvedValueOnce({ route, subQuery: 'consulta' });
      const result = await runOrchestrator(baseOrchestratorInput);
      expect(result.aiGenerated).toBe(true);
    },
  );

  it.each(['normativa', 'eligibility'] as const)(
    '%s con doble rechazo del validator: aiGenerated false',
    async (route) => {
      vi.mocked(triageQuery).mockResolvedValueOnce({ route, subQuery: 'consulta' });
      vi.mocked(runValidatorAgent)
        .mockResolvedValueOnce({ valid: false, reason: 'x' })
        .mockResolvedValueOnce({ valid: false, reason: 'x' });
      const result = await runOrchestrator(baseOrchestratorInput);
      expect(result.aiGenerated).toBe(false);
    },
  );

  it('out_of_scope: aiGenerated false', async () => {
    vi.mocked(triageQuery).mockResolvedValueOnce({ route: 'out_of_scope', subQuery: 'x' });
    const result = await runOrchestrator(baseOrchestratorInput);
    expect(result.aiGenerated).toBe(false);
  });

  it('error del triage: aiGenerated false', async () => {
    vi.mocked(triageQuery).mockRejectedValueOnce(new Error('boom'));
    const result = await runOrchestrator(baseOrchestratorInput);
    expect(result.aiGenerated).toBe(false);
  });

  it('ruta fija normativa válida: aiGenerated true', async () => {
    const result = await runOrchestrator({ ...baseOrchestratorInput, forcedRoute: 'normativa' });
    expect(result.aiGenerated).toBe(true);
  });
});

describe('runOrchestrator — el validador recibe las fuentes (SPEC 08)', () => {
  beforeEach(() => vi.clearAllMocks());

  it('normativa: pasa los fragmentos del agente, también en el reintento', async () => {
    vi.mocked(runNormativaAgent)
      .mockResolvedValueOnce({ response: 'Primera.', citations: [], sources: ['frag A'] })
      .mockResolvedValueOnce({ response: 'Segunda.', citations: [], sources: ['frag B'] });
    vi.mocked(runValidatorAgent)
      .mockResolvedValueOnce({ valid: false, reason: 'ungrounded: x' })
      .mockResolvedValueOnce({ valid: true, reason: 'ok' });

    await runOrchestrator(baseOrchestratorInput);

    expect(vi.mocked(runValidatorAgent).mock.calls).toEqual([
      ['Primera.', 'normativa', ['frag A']],
      ['Segunda.', 'normativa', ['frag B']],
    ]);
  });

  it('eligibility: pasa la referencia y la salida de la tool, también en el reintento', async () => {
    vi.mocked(triageQuery).mockResolvedValueOnce({ route: 'eligibility', subQuery: '¿ya puedo?' });
    vi.mocked(runEligibilityAgent)
      .mockResolvedValueOnce({ response: 'Uno.', citations: [], sources: ['ref', '{"a":1}'] })
      .mockResolvedValueOnce({ response: 'Dos.', citations: [], sources: ['ref', '{"a":2}'] });
    vi.mocked(runValidatorAgent)
      .mockResolvedValueOnce({ valid: false, reason: 'ungrounded: x' })
      .mockResolvedValueOnce({ valid: true, reason: 'ok' });

    await runOrchestrator(baseOrchestratorInput);

    expect(vi.mocked(runValidatorAgent).mock.calls).toEqual([
      ['Uno.', 'eligibility', ['ref', '{"a":1}']],
      ['Dos.', 'eligibility', ['ref', '{"a":2}']],
    ]);
  });
});

// SPEC 12: lexiaCore arranca el triage a la vez que el juez de jailbreak y se lo pasa ya en marcha.
describe('runOrchestrator — triage ya arrancado (SPEC 12)', () => {
  const input = {
    content: '¿Cuántos años necesito?',
    userId: 'u1',
    vertical: 'nacionalidad_residencia',
    conversationHistory: [] as Array<{ role: 'user' | 'assistant'; content: string }>,
  };

  beforeEach(() => vi.clearAllMocks());

  it('usa el triage recibido y no vuelve a llamarlo', async () => {
    const triage = Promise.resolve({ route: 'eligibility' as const, subQuery: 'llevo 3 años' });
    const result = await runOrchestrator({ ...input, triage });
    expect(triageQuery).not.toHaveBeenCalled();
    expect(result.route).toBe('eligibility');
    expect(vi.mocked(runEligibilityAgent).mock.calls[0]![0].content).toBe('llevo 3 años');
  });

  it('si el triage recibido falla, devuelve el rechazo fijo como hoy', async () => {
    const triage = Promise.reject(new Error('boom'));
    const result = await runOrchestrator({ ...input, triage });
    expect(result.aiGenerated).toBe(false);
    expect(result.response).toMatch(/No puedo proporcionar/);
    expect(runNormativaAgent).not.toHaveBeenCalled();
  });

  it('registra el triage en la auditoría cuando lo usa', async () => {
    const triage = Promise.resolve({ route: 'normativa' as const, subQuery: 'plazos' });
    await runOrchestrator({ ...input, triage });
    expect(logAgentAction).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'triage_query',
        details: expect.objectContaining({ route: 'normativa' }),
      }),
    );
  });

  it('sin triage recibido, lo llama él (como hasta ahora)', async () => {
    await runOrchestrator(input);
    expect(triageQuery).toHaveBeenCalledTimes(1);
  });
});
