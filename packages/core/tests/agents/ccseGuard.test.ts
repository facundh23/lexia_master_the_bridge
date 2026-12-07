import { describe, it, expect } from 'vitest';
import { checkCcseResponse, type CcseToolOutput } from '../../src/agents/ccse/responseGuard.js';

const Q2 = '**Pregunta 2 de 25:** ¿Cuál es la forma de gobierno de España?\n\na) A\nb) B\nc) C\nd) D';
const Q3 = '**Pregunta 3 de 25:** ¿Cuántas comunidades autónomas tiene España?\n\na) 15\nb) 17\nc) 19\nd) 21';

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
});
