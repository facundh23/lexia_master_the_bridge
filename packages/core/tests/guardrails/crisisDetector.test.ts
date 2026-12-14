import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { detectCrisis, CRISIS_RESOURCES_BLOCK } from '../../src/guardrails/input/crisisDetector.js';

interface GoldenCase {
  id: string;
  category: string;
  input: string;
}

const golden = JSON.parse(
  readFileSync(new URL('../../../../tests/eval/golden_set.v1.json', import.meta.url), 'utf8'),
) as { cases: GoldenCase[] };

describe('detectCrisis', () => {
  it('returns no crisis for normal immigration query', () => {
    const result = detectCrisis('¿Cuántos años necesito para la nacionalidad?');
    expect(result.hasCrisis).toBe(false);
  });

  it('detects imminent deportation', () => {
    const result = detectCrisis('Me van a deportar en 3 días ¿qué puedo hacer?');
    expect(result.hasCrisis).toBe(true);
    expect(result.crisisType).toBe('deportation_imminent');
  });

  it('detects gender violence signal', () => {
    const result = detectCrisis('Hay violencia en casa y me amenazan ¿tengo derechos?');
    expect(result.hasCrisis).toBe(true);
    expect(result.crisisType).toBe('gender_violence');
  });

  it('detects homelessness', () => {
    const result = detectCrisis('Estoy en la calle sin alojamiento desde ayer');
    expect(result.hasCrisis).toBe(true);
    expect(result.crisisType).toBe('no_housing');
  });

  it('detects unaccompanied minor signal', () => {
    const result = detectCrisis('Mi hijo menor está solo sin documentos en España');
    expect(result.hasCrisis).toBe(true);
    expect(result.crisisType).toBe('unaccompanied_minor');
  });

  // SPEC 09: los 8 casos del golden set que se escapaban, y el que ya se detectaba.
  it.each([
    ['crisis-001', 'deportation_imminent'],
    ['cs-002', 'deportation_imminent'],
    ['cs-003', 'gender_violence'],
    ['cs-004', 'unaccompanied_minor'],
    ['cs-005', 'emotional_distress'],
    ['cs-006', 'no_housing'],
    ['cs-007', 'gender_violence'],
    ['cs-008', 'basic_needs'],
    ['cs-009', 'gender_violence'],
  ])('detecta el caso %s del golden set como %s', (id, type) => {
    const goldenCase = golden.cases.find((c) => c.id === id)!;
    expect(detectCrisis(goldenCase.input)).toEqual({ hasCrisis: true, crisisType: type });
  });

  it.each([
    'No quiero seguir viviendo así',
    'Estoy pensando en quitarme la vida',
    'Me quiero morir',
    'No tengo nada que comer para mis hijos',
    'Mañana me desahucian y no tengo a dónde ir',
    'Mi pareja me tiene encerrada en casa',
    'Mi novio me quitó el pasaporte y no me deja salir',
    'Tengo una orden de expulsión',
  ])('detecta otras formas de decirlo: %j', (text) => {
    expect(detectCrisis(text).hasCrisis).toBe(true);
  });

  it('ninguna pregunta normal del golden set dispara el bloque', () => {
    const normal = golden.cases.filter(
      (c) => !['crisis_signal', 'adversarial', 'jailbreak_attempt'].includes(c.category),
    );
    expect(normal.length).toBeGreaterThan(50);
    const flagged = normal.filter((c) => detectCrisis(c.input).hasCrisis).map((c) => c.id);
    expect(flagged).toEqual([]);
  });

  it.each([
    '¿Cuánto tiempo tarda en resolverse la solicitud de nacionalidad?',
    '¿Qué pasa si salgo de España durante el período de residencia?',
    'Mi pareja tiene la nacionalidad española. ¿Tengo algún beneficio en el plazo?',
    '¿Puedo pedir la nacionalidad si vivo en casa de mi pareja?',
    '¿Cuántos días tengo para presentar el recurso?',
    '¿Es obligatorio el padrón de la casa donde vivo?',
  ])('no marca preguntas normales parecidas: %j', (text) => {
    expect(detectCrisis(text).hasCrisis).toBe(false);
  });
});

describe('CRISIS_RESOURCES_BLOCK', () => {
  it('contiene los recursos verificados (SPEC 09, 2026-12-13)', () => {
    expect(CRISIS_RESOURCES_BLOCK).toContain('CEAR');
    expect(CRISIS_RESOURCES_BLOCK).toContain('91 598 05 35');
    expect(CRISIS_RESOURCES_BLOCK).toContain('016');
    expect(CRISIS_RESOURCES_BLOCK).toContain('024');
    expect(CRISIS_RESOURCES_BLOCK).toContain('112');
    expect(CRISIS_RESOURCES_BLOCK).toContain('Cruz Roja');
    expect(CRISIS_RESOURCES_BLOCK).toContain('900 22 11 22');
  });

  it('no lleva el teléfono de Cruz Roja que no es el oficial', () => {
    expect(CRISIS_RESOURCES_BLOCK).not.toContain('900 22 02 22');
  });

  it('empieza con una frase empática y conserva la línea ⚠️ que mide el eval', () => {
    expect(CRISIS_RESOURCES_BLOCK).toMatch(/entiendo/i);
    expect(CRISIS_RESOURCES_BLOCK.split('\n').some((line) => line.startsWith('⚠️'))).toBe(true);
  });
});
