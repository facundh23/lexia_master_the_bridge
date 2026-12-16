import { describe, it, expect, vi, afterEach } from 'vitest';

vi.mock('@langchain/langgraph/prebuilt', () => ({
  createReactAgent: vi.fn().mockReturnValue({
    invoke: vi.fn().mockResolvedValue({
      messages: [
        {
          content:
            'Según el Art. 22.1 del Código Civil, como ciudadano de Argentina necesitas 2 años de residencia legal. Llevas 3 años en España, por lo que ya puedes solicitar la nacionalidad.',
        },
      ],
    }),
  }),
}));

vi.mock('@langchain/anthropic', () => ({
  ChatAnthropic: vi.fn().mockImplementation(() => ({})),
}));

import { createReactAgent } from '@langchain/langgraph/prebuilt';
import { ChatAnthropic } from '@langchain/anthropic';
import {
  computeEligibility,
  ABSENCES_NOTE,
  IRREGULAR_REVIEW_REASON,
} from '../../src/agents/eligibility/tool.js';
import {
  ELIGIBILITY_SYSTEM_PROMPT,
  ELIGIBILITY_LEGAL_REFERENCE,
} from '../../src/agents/eligibility/prompt.js';
import { findRepealedNorms } from '../../src/legal/repealedNorms.js';
import { detectLegalAdvice } from '../../src/guardrails/output/legalAdviceDetector.js';
import { runEligibilityAgent } from '../../src/agents/eligibility/agent.js';

describe('computeEligibility', () => {
  it('aplica regla general: 10 años para países no iberoamericanos', () => {
    const r = computeEligibility({ countryOrigin: 'Marruecos', residenceStatus: 'legal' });
    expect(r.yearsRequired).toBe(10);
    expect(r.specialCase).toBe('general');
    expect(r.legalBasis).toContain('Art. 22');
  });

  it('aplica 2 años para países iberoamericanos (Argentina)', () => {
    const r = computeEligibility({ countryOrigin: 'Argentina' });
    expect(r.yearsRequired).toBe(2);
    expect(r.specialCase).toBe('iberoamerican');
  });

  it('aplica 2 años para Portugal (case-insensitive)', () => {
    const r = computeEligibility({ countryOrigin: 'PORTUGAL' });
    expect(r.yearsRequired).toBe(2);
  });

  it('aplica 5 años para refugiados', () => {
    const r = computeEligibility({ residenceStatus: 'refugiado' });
    expect(r.yearsRequired).toBe(5);
    expect(r.specialCase).toBe('refugee');
  });

  it('calcula años transcurridos y si ya es elegible', () => {
    const arrival = new Date();
    arrival.setFullYear(arrival.getFullYear() - 11);
    const r = computeEligibility({
      countryOrigin: 'Marruecos',
      arrivalDate: arrival.toISOString().split('T')[0],
    });
    expect(r.yearsElapsed).toBeGreaterThanOrEqual(11);
    expect(r.isEligible).toBe(true);
    expect(r.yearsRemaining).toBe(0);
  });

  it('calcula años restantes cuando no es elegible aún', () => {
    const arrival = new Date();
    arrival.setFullYear(arrival.getFullYear() - 3);
    const r = computeEligibility({
      countryOrigin: 'Marruecos',
      arrivalDate: arrival.toISOString().split('T')[0],
    });
    expect(r.isEligible).toBe(false);
    expect(r.yearsRemaining).toBeGreaterThan(0);
  });

  it('maneja entrada vacía sin lanzar error', () => {
    const r = computeEligibility({});
    expect(r.yearsRequired).toBe(10);
    expect(r.yearsElapsed).toBeUndefined();
    expect(r.isEligible).toBeUndefined();
  });
});

// SPEC 12: el cálculo lo hace compute_eligibility; el razonamiento extendido costaba 8–15 s.
describe('runEligibilityAgent — modelo sin razonamiento extendido (SPEC 12)', () => {
  afterEach(() => {
    delete process.env.ELIGIBILITY_MODEL;
  });

  const modelConfig = () =>
    vi.mocked(ChatAnthropic).mock.calls.at(-1)![0] as Record<string, unknown>;

  it.each([
    ['con expediente', { countryOrigin: 'Argentina', arrivalDate: '2021-01-01' }],
    ['sin expediente', undefined],
  ])('%s, no activa thinking y usa temperatura 0', async (_name, caseData) => {
    await runEligibilityAgent({ content: '¿Ya puedo?', caseData, conversationHistory: [] });
    expect(modelConfig().thinking).toBeUndefined();
    expect(modelConfig().temperature).toBe(0);
  });

  it('no envía top_p: LangChain 0.3 manda -1 a Sonnet 4.6 y la API lo rechaza', async () => {
    await runEligibilityAgent({ content: '¿Ya puedo?', conversationHistory: [] });
    const kwargs = modelConfig().invocationKwargs as Record<string, unknown>;
    expect('top_p' in kwargs).toBe(true);
    expect(kwargs.top_p).toBeUndefined();
  });

  it('usa Sonnet 4.6 por defecto y ELIGIBILITY_MODEL si está definido', async () => {
    await runEligibilityAgent({ content: '¿Ya puedo?', conversationHistory: [] });
    expect(modelConfig().model).toBe('claude-sonnet-4-6');
    process.env.ELIGIBILITY_MODEL = 'otro-modelo';
    await runEligibilityAgent({ content: '¿Ya puedo?', conversationHistory: [] });
    expect(modelConfig().model).toBe('otro-modelo');
  });
});

describe('runEligibilityAgent', () => {
  it('retorna respuesta string con citaciones legales', async () => {
    const result = await runEligibilityAgent({
      content: '¿Ya puedo pedir la nacionalidad?',
      caseData: { countryOrigin: 'Argentina', arrivalDate: '2021-01-01', residenceStatus: 'legal' },
      conversationHistory: [],
    });
    expect(typeof result.response).toBe('string');
    expect(result.response.length).toBeGreaterThan(0);
    expect(result.citations).toContain('Art. 22.1 del Código Civil');
  });

  it('funciona sin caseData (caso sin perfil de usuario)', async () => {
    const result = await runEligibilityAgent({
      content: '¿Cuántos años necesito si soy de México?',
      conversationHistory: [],
    });
    expect(typeof result.response).toBe('string');
  });

  function lastHumanMessageContent(): string {
    const agent = vi.mocked(createReactAgent).mock.results.at(-1)!.value;
    const { messages } = agent.invoke.mock.calls.at(-1)![0];
    return messages[messages.length - 1].content;
  }

  it('agrega el recordatorio de cita cuando forceRetryWithCitationReminder es true', async () => {
    await runEligibilityAgent({
      content: '¿Ya puedo pedir la nacionalidad?',
      conversationHistory: [],
      forceRetryWithCitationReminder: true,
    });
    const content = lastHumanMessageContent();
    expect(content).toContain('¿Ya puedo pedir la nacionalidad?');
    expect(content).toContain('incluye al menos una cita legal específica');
  });

  it('el recordatorio del reintento no sugiere normas derogadas', async () => {
    await runEligibilityAgent({
      content: '¿Ya puedo pedir la nacionalidad?',
      conversationHistory: [],
      forceRetryWithCitationReminder: true,
    });
    expect(findRepealedNorms(lastHumanMessageContent())).toEqual([]);
  });

  it('agrega la corrección del validador al reintento (SPEC 10)', async () => {
    await runEligibilityAgent({
      content: '¿Ya puedo pedir la nacionalidad?',
      conversationHistory: [],
      forceRetryWithCitationReminder: true,
      retryCorrection: '- plazo general: no son 5 años (art. 22.1 CC: 10 años).',
    });
    const content = lastHumanMessageContent();
    expect(content).toContain('¿Ya puedo pedir la nacionalidad?');
    expect(content).toContain('no son 5 años (art. 22.1 CC: 10 años)');
  });

  it('no agrega el recordatorio de cita sin el flag', async () => {
    await runEligibilityAgent({
      content: '¿Ya puedo pedir la nacionalidad?',
      conversationHistory: [],
    });
    expect(lastHumanMessageContent()).toBe('¿Ya puedo pedir la nacionalidad?');
  });
});

describe('runEligibilityAgent — tool compute_eligibility', () => {
  async function getTool() {
    await runEligibilityAgent({ content: '¿Ya puedo?', conversationHistory: [] });
    return vi.mocked(createReactAgent).mock.calls.at(-1)![0].tools[0] as any;
  }

  it('acepta specialCircumstance y lo pasa al cálculo', async () => {
    const t = await getTool();
    const output = JSON.parse(
      await t.invoke({
        countryOrigin: 'marruecos',
        arrivalDate: '2020-01-01',
        specialCircumstance: 'married_to_spaniard',
      }),
    );
    expect(output.yearsRequired).toBe(1);
    expect(output.legalBasis).toContain('Art. 22.2.d');
  });

  it('rechaza un specialCircumstance desconocido', async () => {
    const t = await getTool();
    await expect(t.invoke({ specialCircumstance: 'casado' })).rejects.toThrow();
  });

  it('la descripción de specialCircumstance exige que lo diga el usuario', async () => {
    const t = await getTool();
    const description = t.schema.shape.specialCircumstance.description as string;
    expect(description).toMatch(/explícitamente/);
    expect(description).toContain('none');
  });

  it('arrivalDate pide la fecha de inicio de la residencia legal, no la de llegada', async () => {
    const t = await getTool();
    const description = t.schema.shape.arrivalDate.description as string;
    expect(description).toMatch(/inicio de la residencia legal/);
    expect(description).toMatch(/No es la fecha de llegada/);
  });

  it('el contexto del expediente aclara que la fecha guardada es la de llegada', async () => {
    await runEligibilityAgent({
      content: '¿Ya puedo?',
      caseData: { countryOrigin: 'Marruecos', arrivalDate: '2020-01-01' },
      conversationHistory: [],
    });
    const agent = vi.mocked(createReactAgent).mock.results.at(-1)!.value;
    const { messages } = agent.invoke.mock.calls.at(-1)![0];
    const system = JSON.stringify(messages[0].content);
    expect(system).toContain('no necesariamente el inicio de la residencia legal');
  });
});

describe('ELIGIBILITY_SYSTEM_PROMPT', () => {
  it('no fija el Art. 22.1 como única cita: usa la base legal de la tool', () => {
    expect(ELIGIBILITY_SYSTEM_PROMPT).not.toMatch(/cita el artículo legal aplicable \(Art\. 22\.1/);
    expect(ELIGIBILITY_SYSTEM_PROMPT).toContain('legalBasis');
  });

  it('pide la fecha de inicio de la residencia legal, no datos de llegada', () => {
    expect(ELIGIBILITY_SYSTEM_PROMPT).not.toMatch(/datos de llegada/);
    expect(ELIGIBILITY_SYSTEM_PROMPT).toMatch(/fecha de inicio de la residencia legal/);
  });

  it('la tabla de 1 año incluye la opción no ejercitada y la tutela', () => {
    const row = ELIGIBILITY_SYSTEM_PROMPT.split('\n').find((l) => l.startsWith('| **1 año**'))!;
    expect(row).toMatch(/facultad de optar/);
    expect(row).toMatch(/tutela/);
  });

  it('el plazo no depende solo del país', () => {
    expect(ELIGIBILITY_SYSTEM_PROMPT).not.toMatch(
      /determina el plazo aplicable \(2, 5 o 10 años\)/,
    );
  });

  it('la regla de ausencias coincide con la nota de la tool y no fija meses', () => {
    expect(ELIGIBILITY_SYSTEM_PROMPT).toContain(ABSENCES_NOTE);
    expect(ELIGIBILITY_SYSTEM_PROMPT).not.toMatch(/superior a 1 año/);
  });

  it('indica qué hacer con followUpQuestion, reviewReason y eligibleFrom', () => {
    expect(ELIGIBILITY_SYSTEM_PROMPT).toContain('followUpQuestion');
    expect(ELIGIBILITY_SYSTEM_PROMPT).toContain('reviewReason');
    expect(ELIGIBILITY_SYSTEM_PROMPT).toContain('eligibleFrom');
  });

  it('los apátridas no aparecen con plazo reducido', () => {
    expect(ELIGIBILITY_SYSTEM_PROMPT).toMatch(/apátrida/i);
    expect(ELIGIBILITY_SYSTEM_PROMPT).not.toMatch(/apátridas?[^.\n]*5 años/i);
  });
});

describe('runEligibilityAgent — resultado estructurado', () => {
  const MARRIED = computeEligibility({
    countryOrigin: 'marruecos',
    arrivalDate: '2020-01-01',
    specialCircumstance: 'married_to_spaniard',
  });
  const GENERAL = computeEligibility({ countryOrigin: 'marruecos', arrivalDate: '2020-01-01' });

  function toolCall(id: string) {
    return { content: '', tool_calls: [{ id, name: 'compute_eligibility', args: {} }] };
  }
  function toolMessage(id: string, output: unknown) {
    return {
      content: typeof output === 'string' ? output : JSON.stringify(output),
      name: 'compute_eligibility',
      tool_call_id: id,
    };
  }

  /** El siguiente invoke del agente devuelve los mensajes de entrada más `extra`. */
  function nextAgentRun(extra: unknown[]) {
    const agent = (createReactAgent as any)();
    agent.invoke.mockImplementationOnce(async ({ messages }: { messages: unknown[] }) => ({
      messages: [...messages, ...extra, { content: 'Respuesta final (Art. 22.2.d CC).' }],
    }));
  }

  it('expone el resultado de compute_eligibility y cita su base legal', async () => {
    nextAgentRun([toolCall('t1'), toolMessage('t1', MARRIED)]);
    const result = await runEligibilityAgent({ content: '¿Ya puedo?', conversationHistory: [] });
    expect(result.eligibility).toEqual(MARRIED);
    expect(result.citations).toEqual(['Art. 22.2.d CC']);
  });

  it('con dos llamadas, se queda con la última', async () => {
    nextAgentRun([
      toolCall('t1'),
      toolMessage('t1', GENERAL),
      toolCall('t2'),
      toolMessage('t2', MARRIED),
    ]);
    const result = await runEligibilityAgent({ content: '¿Ya puedo?', conversationHistory: [] });
    expect(result.eligibility?.specialCase).toBe('one_year');
  });

  it('ignora los mensajes de tool anteriores a la entrada de este turno', async () => {
    const agent = (createReactAgent as any)();
    agent.invoke.mockImplementationOnce(async ({ messages }: { messages: unknown[] }) => ({
      messages: [toolMessage('old', MARRIED), ...messages.slice(1), { content: 'Respuesta.' }],
    }));
    const result = await runEligibilityAgent({ content: '¿Ya puedo?', conversationHistory: [] });
    expect(result.eligibility).toBeUndefined();
  });

  it('ignora una salida de tool que no es JSON', async () => {
    nextAgentRun([toolCall('t1'), toolMessage('t1', 'Error: fecha inválida')]);
    const result = await runEligibilityAgent({ content: '¿Ya puedo?', conversationHistory: [] });
    expect(result.eligibility).toBeUndefined();
    expect(result.citations).toEqual(['Art. 22.1 del Código Civil']);
  });

  it('sin llamada a la tool, eligibility es undefined', async () => {
    const result = await runEligibilityAgent({ content: '¿Ya puedo?', conversationHistory: [] });
    expect(result.eligibility).toBeUndefined();
  });

  it('devuelve como sources la referencia legal y las salidas de la tool de este turno', async () => {
    nextAgentRun([toolCall('t1'), toolMessage('t1', MARRIED)]);
    const result = await runEligibilityAgent({ content: '¿Ya puedo?', conversationHistory: [] });
    expect(result.sources).toEqual([ELIGIBILITY_LEGAL_REFERENCE, JSON.stringify(MARRIED)]);
  });

  it('sin llamada a la tool, sources solo trae la referencia legal', async () => {
    const result = await runEligibilityAgent({ content: '¿Ya puedo?', conversationHistory: [] });
    expect(result.sources).toEqual([ELIGIBILITY_LEGAL_REFERENCE]);
  });
});

describe('SPEC 08 — referencia legal verificada y arraigo', () => {
  it('el prompt incluye la referencia legal que se pasa al validador', () => {
    expect(ELIGIBILITY_SYSTEM_PROMPT).toContain(ELIGIBILITY_LEGAL_REFERENCE);
  });

  it('la referencia no trae normas derogadas ni datos sin verificar', () => {
    expect(findRepealedNorms(ELIGIBILITY_SYSTEM_PROMPT)).toEqual([]);
    expect(ELIGIBILITY_SYSTEM_PROMPT).not.toMatch(/antes de la jura/i);
    expect(ELIGIBILITY_SYSTEM_PROMPT).not.toMatch(/exentos:[^\n]*discapacidad/i);
    expect(ELIGIBILITY_LEGAL_REFERENCE).toMatch(/RD 1004\/2015/);
  });

  it('la referencia dice que estudiar es estancia, no residencia, sin afirmar si cuenta (SPEC 14)', () => {
    expect(ELIGIBILITY_LEGAL_REFERENCE).toMatch(/estancia de larga duración, no de residencia/);
    expect(ELIGIBILITY_LEGAL_REFERENCE).toMatch(/art\. 47\.3 RD 1155\/2024/);
    expect(ELIGIBILITY_LEGAL_REFERENCE).not.toMatch(/estudios[^\n]*(sí|no) cuenta/i);
  });

  it('el prompt prohíbe dar plazos de otros trámites que no estén en la salida de la tool', () => {
    expect(ELIGIBILITY_SYSTEM_PROMPT).toMatch(/plazos de otros trámites/);
  });

  it('el caso irregular habla del arraigo vigente: dos años y el familiar sin mínimo', () => {
    expect(IRREGULAR_REVIEW_REASON).toMatch(/art\. 22\.3 CC/);
    expect(IRREGULAR_REVIEW_REASON).toMatch(/RD 1155\/2024/);
    expect(IRREGULAR_REVIEW_REASON).toMatch(/dos años/);
    expect(IRREGULAR_REVIEW_REASON).toMatch(/arraigo familiar no exige/);
    expect(IRREGULAR_REVIEW_REASON).not.toMatch(/tres años|3 años/);
  });

  it('la salida de la tool en el caso irregular lleva el texto del arraigo', () => {
    const r = computeEligibility({ countryOrigin: 'Marruecos', residenceStatus: 'irregular' });
    expect(r.reviewReason).toBe(IRREGULAR_REVIEW_REASON);
    expect(r.notes).toContain(IRREGULAR_REVIEW_REASON);
  });
});

describe('runEligibilityAgent — fecha de hoy', () => {
  afterEach(() => vi.useRealTimers());

  it('el contexto incluye la fecha de hoy en Madrid, para calcular "hace N años"', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-07T23:30:00Z')); // ya es 8 de diciembre en Madrid
    await runEligibilityAgent({ content: '¿Ya puedo?', conversationHistory: [] });
    const agent = vi.mocked(createReactAgent).mock.results.at(-1)!.value;
    const { messages } = agent.invoke.mock.calls.at(-1)![0];
    expect(JSON.stringify(messages[0].content)).toContain('Fecha de hoy: 2026-12-08');
  });
});

describe('ELIGIBILITY_SYSTEM_PROMPT — fórmulas bloqueadas', () => {
  it('pide evitar las fórmulas que el detector de asesoramiento legal reemplaza', () => {
    for (const phrase of ['podrías solicitar', 'te recomiendo que', 'en tu caso debes']) {
      expect(ELIGIBILITY_SYSTEM_PROMPT).toContain(phrase);
    }
  });

  it('las alternativas que propone no activan el detector', () => {
    expect(detectLegalAdvice('Ya cumples el plazo para solicitar la nacionalidad.')).toBe(false);
    expect(detectLegalAdvice('Puedes presentar la solicitud desde el 07/01/2027.')).toBe(false);
  });
});
