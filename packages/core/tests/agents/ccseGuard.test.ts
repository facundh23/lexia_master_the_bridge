import { describe, it, expect } from 'vitest';
import {
  buildCcseFallback,
  checkCcseResponse,
  type CcseToolOutput,
} from '../../src/agents/ccse/responseGuard.js';

const Q2 =
  '**Pregunta 2 de 25:** ¿Cuál es la forma de gobierno de España?\n\na) A\nb) B\nc) C\nd) D';
const Q3 =
  '**Pregunta 3 de 25:** ¿Cuántas comunidades autónomas tiene España?\n\na) 15\nb) 17\nc) 19\nd) 21';

const answered: CcseToolOutput = {
  name: 'answer_ccse_question',
  output: { isCorrect: false, recordedAnswer: 'c) C', correctAnswer: 'b) B', nextDisplay: Q3 },
};

describe('checkCcseResponse', () => {
  it('acepta una corrección que viene de answer_ccse_question', () => {
    const response = `❌ Incorrecto.\nTu respuesta: c) C\nRespuesta correcta: b) B\n\n${Q3}`;
    expect(checkCcseResponse(response, [answered], { stateTexts: [Q2] })).toEqual({ ok: true });
  });

  it('rechaza una corrección inventada sin llamar a la tool', () => {
    const response = `❌ Incorrecto.\nTu respuesta: c) C\nRespuesta correcta: b) B\n\n${Q3}`;
    expect(checkCcseResponse(response, [], { stateTexts: [Q2] })).toEqual({
      ok: false,
      reason: 'correction_without_tool',
    });
  });

  it('rechaza una corrección si la tool devolvió un error', () => {
    const failed: CcseToolOutput = {
      name: 'answer_ccse_question',
      output: { error: 'NOT_CURRENT_QUESTION' },
    };
    const response = '✅ ¡Correcto!';
    expect(checkCcseResponse(response, [failed], { stateTexts: [Q2] })).toMatchObject({
      ok: false,
      reason: 'correction_without_tool',
    });
  });

  it('acepta mostrar la pregunta pendiente del estado (retomar)', () => {
    const response = `Perfecto, seguimos.\n\n${Q2}`;
    expect(checkCcseResponse(response, [], { stateTexts: [Q2] })).toEqual({ ok: true });
  });

  it('rechaza una pregunta que no viene de ninguna tool ni del estado', () => {
    const response = `Seguimos.\n\n${Q3}`;
    expect(checkCcseResponse(response, [], { stateTexts: [Q2] })).toEqual({
      ok: false,
      reason: 'question_not_from_tool',
    });
  });

  it('rechaza un progreso que no coincide con el progressText de una tool o del estado', () => {
    const response = 'Llevas 2 de 25 preguntas respondidas (2 correctas). ¿Retomas o abandonas?';
    const exists: CcseToolOutput = {
      name: 'start_ccse_quiz',
      output: {
        error: 'ACTIVE_ATTEMPT_EXISTS',
        progressText: 'Llevas 1 de 25 pregunta respondida (1 correcta).',
      },
    };
    expect(checkCcseResponse(response, [exists], { stateTexts: [Q2] })).toEqual({
      ok: false,
      reason: 'progress_not_from_tool',
    });
  });

  it('acepta el progressText exacto', () => {
    const response =
      'Llevas 1 de 25 pregunta respondida (1 correcta). ¿Quieres retomarlo o abandonarlo?';
    expect(
      checkCcseResponse(response, [], {
        stateTexts: ['progressText: Llevas 1 de 25 pregunta respondida (1 correcta).'],
      }),
    ).toEqual({ ok: true });
  });

  it('acepta un mensaje sin correcciones, preguntas ni progreso', () => {
    expect(
      checkCcseResponse('¿Quieres empezar un simulacro del CCSE?', [], { stateTexts: [] }),
    ).toEqual({ ok: true });
  });
  it('rechaza un ✅ cuando la tool dijo que la respuesta era incorrecta', () => {
    const response = `✅ ¡Correcto!\nTu respuesta: c) C\nRespuesta correcta: b) B\n\n${Q3}`;
    expect(checkCcseResponse(response, [answered], { stateTexts: [] })).toEqual({
      ok: false,
      reason: 'correction_mismatch',
    });
  });

  it('rechaza una opción registrada o correcta distinta de la que devolvió la tool', () => {
    const response = `❌ Incorrecto.\n**Tu respuesta:** c) C\n**Respuesta correcta:** d) D\n\n${Q3}`;
    expect(checkCcseResponse(response, [answered], { stateTexts: [] })).toEqual({
      ok: false,
      reason: 'correction_mismatch',
    });
  });

  it('rechaza una fuente que no devolvió la tool', () => {
    const response = `❌ Incorrecto.\nTu respuesta: c) C\nRespuesta correcta: b) B\nFuente: Wikipedia\n\n${Q3}`;
    expect(checkCcseResponse(response, [answered], { stateTexts: [] })).toEqual({
      ok: false,
      reason: 'source_not_from_tool',
    });
  });

  it('acepta la fuente exacta de la tool', () => {
    const withSource: CcseToolOutput = {
      name: 'answer_ccse_question',
      output: { ...answered.output, source: 'Manual CCSE, Tarea 1' },
    };
    const response = `❌ Incorrecto.\nTu respuesta: c) C\nRespuesta correcta: b) B\nFuente: Manual CCSE, Tarea 1\n\n${Q3}`;
    expect(checkCcseResponse(response, [withSource], { stateTexts: [] })).toEqual({ ok: true });
  });

  it('detecta una pregunta inventada aunque no use negrita', () => {
    const response = 'Pregunta 3 de 25: ¿Quién inventó la fregona?\n\na) X\nb) Y';
    expect(checkCcseResponse(response, [], { stateTexts: [Q2] })).toEqual({
      ok: false,
      reason: 'question_not_from_tool',
    });
  });

  it('rechaza una pregunta con las opciones reescritas', () => {
    const response = Q2.replace('b) B', 'b) Bé');
    expect(checkCcseResponse(response, [], { stateTexts: [Q2] })).toEqual({
      ok: false,
      reason: 'question_not_from_tool',
    });
  });

  it('rechaza un resultado final que no coincide con el resultText de la tool', () => {
    const finished: CcseToolOutput = {
      name: 'answer_ccse_question',
      output: {
        isCorrect: true,
        recordedAnswer: 'b) B',
        correctAnswer: 'b) B',
        nextDisplay: null,
        finished: { resultText: 'Resultado: 16 de 25 aciertos (64%). APROBADO.' },
      },
    };
    const ok = '✅ ¡Correcto!\n\nResultado: 16 de 25 aciertos (64%). APROBADO.';
    const fake = '✅ ¡Correcto!\n\nResultado: 20 de 25 aciertos (80%). APROBADO.';
    expect(checkCcseResponse(ok, [finished], { stateTexts: [] })).toEqual({ ok: true });
    expect(checkCcseResponse(fake, [finished], { stateTexts: [] })).toEqual({
      ok: false,
      reason: 'result_not_from_tool',
    });
  });
});

describe('buildCcseFallback', () => {
  it('arma la corrección y la siguiente pregunta a partir de answer_ccse_question', () => {
    const text = buildCcseFallback([answered], null);
    expect(text).toContain('❌ Incorrecto');
    expect(text).toContain('Tu respuesta: c) C');
    expect(text).toContain('Respuesta correcta: b) B');
    expect(text).toContain(Q3);
    expect(checkCcseResponse(text, [answered], { stateTexts: [] })).toEqual({ ok: true });
  });

  it('muestra el progressText y pregunta si retomar cuando ya hay un intento abierto', () => {
    const exists: CcseToolOutput = {
      name: 'start_ccse_quiz',
      output: {
        error: 'ACTIVE_ATTEMPT_EXISTS',
        progressText: 'Llevas 1 de 25 pregunta respondida (1 correcta).',
      },
    };
    const text = buildCcseFallback([exists], null);
    expect(text).toContain('Llevas 1 de 25 pregunta respondida (1 correcta).');
    expect(text).toMatch(/retomar/i);
  });

  it('sin tools útiles, vuelve a mostrar la pregunta pendiente del estado', () => {
    expect(buildCcseFallback([], Q2)).toContain(Q2);
  });

  it('si se rechazó una corrección sin tool, avisa que la respuesta no se registró', () => {
    const text = buildCcseFallback([], Q2, 'correction_without_tool');
    expect(text).toContain('No llegué a registrar tu respuesta');
    expect(text).toContain(Q2);
  });

  it('por otros motivos de rechazo, no dice que la respuesta no se registró', () => {
    expect(buildCcseFallback([], Q2, 'question_not_from_tool')).not.toContain('No llegué');
  });

  it('sin tools ni intento abierto, ofrece empezar un simulacro', () => {
    expect(buildCcseFallback([], null)).toMatch(/simulacro/);
  });
});
