import { describe, it, expect, vi } from 'vitest';

vi.mock('@langchain/anthropic', () => ({
  ChatAnthropic: vi.fn().mockImplementation(() => ({
    withStructuredOutput: vi.fn().mockReturnValue({
      invoke: vi.fn().mockResolvedValue({ valid: true, reason: 'all_checks_passed' }),
    }),
  })),
}));

import { runValidatorAgent } from '../../src/agents/validator/index.js';
import { ChatAnthropic } from '@langchain/anthropic';
import { findRepealedNorms } from '../../src/legal/repealedNorms.js';

const SOURCES = [
  '[Fragmento 1 — codigo_civil]\nArtículo 22.1 del Código Civil. Para la concesión de la nacionalidad por residencia se requiere que ésta haya durado diez años.',
];

function modelReturning(result: { valid: boolean; reason: string }) {
  const invoke = vi.fn().mockResolvedValue(result);
  vi.mocked(ChatAnthropic).mockImplementationOnce(
    () => ({ withStructuredOutput: vi.fn().mockReturnValue({ invoke }) }) as never,
  );
  return invoke;
}

function sentPrompt(invoke: ReturnType<typeof vi.fn>): string {
  return (invoke.mock.calls[0]![0] as { content: string }[])[0]!.content;
}

describe('runValidatorAgent', () => {
  it('validates a compliant response', async () => {
    process.env.ANTHROPIC_API_KEY = 'test-key';
    const response = 'Según el Art. 22 del Código Civil, necesitas 10 años de residencia.';
    const result = await runValidatorAgent(response, 'normativa', SOURCES);
    expect(result.valid).toBe(true);
  });

  it('returns invalid for a response with no citations (simulated)', async () => {
    process.env.ANTHROPIC_API_KEY = 'test-key';
    vi.mocked(ChatAnthropic).mockImplementationOnce(
      () =>
        ({
          withStructuredOutput: vi.fn().mockReturnValue({
            invoke: vi.fn().mockResolvedValue({ valid: false, reason: 'no_citations_found' }),
          }),
        }) as never,
    );
    const result = await runValidatorAgent('Necesitas residir en España.', 'normativa', SOURCES);
    expect(result.valid).toBe(false);
    expect(result.reason).toBe('no_citations_found');
  });

  it('skips validation for out_of_scope route', async () => {
    process.env.ANTHROPIC_API_KEY = 'test-key';
    const result = await runValidatorAgent('Lo siento, está fuera del ámbito.', 'out_of_scope', []);
    expect(result.valid).toBe(true);
    expect(result.reason).toBe('skipped');
  });

  it('fails-open when API key is missing', async () => {
    const original = process.env.ANTHROPIC_API_KEY;
    delete process.env.ANTHROPIC_API_KEY;
    const result = await runValidatorAgent('cualquier respuesta', 'normativa', []);
    expect(result.valid).toBe(true);
    process.env.ANTHROPIC_API_KEY = original;
  });

  it('skips validation for the ccse route without calling the model', async () => {
    process.env.ANTHROPIC_API_KEY = 'test-key';
    vi.mocked(ChatAnthropic).mockClear();
    const result = await runValidatorAgent('¡Correcto! La respuesta es 1978.', 'ccse', []);
    expect(result).toEqual({ valid: true, reason: 'skipped' });
    expect(ChatAnthropic).not.toHaveBeenCalled();
  });

  it('uses the eligibility prompt for the eligibility route', async () => {
    process.env.ANTHROPIC_API_KEY = 'test-key';
    const invoke = vi.fn().mockResolvedValue({ valid: true, reason: 'ok' });
    vi.mocked(ChatAnthropic).mockImplementationOnce(
      () => ({ withStructuredOutput: vi.fn().mockReturnValue({ invoke }) }) as never,
    );
    await runValidatorAgent(
      'Según el Art. 22.1 CC, en tu caso ya cumples.',
      'eligibility',
      SOURCES,
    );
    const sent = JSON.stringify(invoke.mock.calls[0]![0]);
    expect(sent).toContain('eligibility evaluation');
  });

  // Una ruta sin prompt configurado es un bug de configuración: debe verse como error,
  // no disfrazarse de rechazo fail-secure ni recibir en silencio el prompt de normativa.
  it('throws for an unknown route instead of returning a fail-secure rejection', async () => {
    process.env.ANTHROPIC_API_KEY = 'test-key';
    await expect(runValidatorAgent('texto', 'asilo' as never, [])).rejects.toThrow(/asilo/);
  });

  it('throws for an unknown route even without API key', async () => {
    const original = process.env.ANTHROPIC_API_KEY;
    delete process.env.ANTHROPIC_API_KEY;
    await expect(runValidatorAgent('texto', 'asilo' as never, [])).rejects.toThrow(/asilo/);
    process.env.ANTHROPIC_API_KEY = original;
  });

  describe('SPEC 08 — contraste con las fuentes', () => {
    it('rechaza sin llamar al modelo una respuesta que cita una norma derogada', async () => {
      process.env.ANTHROPIC_API_KEY = 'test-key';
      vi.mocked(ChatAnthropic).mockClear();
      const result = await runValidatorAgent(
        'El CCSE lo regula el RD 557/2011, art. 220.',
        'normativa',
        SOURCES,
      );
      expect(result).toEqual({ valid: false, reason: 'repealed_norm:RD 557/2011' });
      expect(ChatAnthropic).not.toHaveBeenCalled();
    });

    it('el rechazo por norma derogada no depende de la API key ni de la ruta validada', async () => {
      const original = process.env.ANTHROPIC_API_KEY;
      delete process.env.ANTHROPIC_API_KEY;
      try {
        const result = await runValidatorAgent(
          'Plazo de un año (art. 94 Ley 30/1992).',
          'eligibility',
          SOURCES,
        );
        expect(result).toEqual({ valid: false, reason: 'repealed_norm:Ley 30/1992' });
      } finally {
        process.env.ANTHROPIC_API_KEY = original;
      }
    });

    it.each(['normativa', 'eligibility'] as const)(
      'en %s, el prompt incluye las fuentes y la regla de contraste',
      async (route) => {
        process.env.ANTHROPIC_API_KEY = 'test-key';
        const invoke = modelReturning({ valid: true, reason: 'ok' });
        await runValidatorAgent('Según el Art. 22.1 CC, diez años.', route, SOURCES);
        const prompt = sentPrompt(invoke);
        expect(prompt).toContain(SOURCES[0]);
        expect(prompt).toMatch(/GROUNDED/);
        expect(prompt.indexOf('<sources>')).toBeLessThan(prompt.indexOf('Response to validate'));
      },
    );

    it('sin fuentes, el prompt exige que no haya afirmaciones concretas', async () => {
      process.env.ANTHROPIC_API_KEY = 'test-key';
      const invoke = modelReturning({ valid: true, reason: 'ok' });
      await runValidatorAgent('No tengo ese dato verificado.', 'normativa', []);
      const prompt = sentPrompt(invoke);
      expect(prompt).toContain('<sources>\n(none)\n</sources>');
      expect(prompt).toMatch(/SOURCES is empty/);
    });

    it('devuelve el motivo del modelo cuando un dato no está en las fuentes', async () => {
      process.env.ANTHROPIC_API_KEY = 'test-key';
      modelReturning({ valid: false, reason: 'ungrounded: "5 años para Brasil"' });
      const result = await runValidatorAgent('Para Brasil son 5 años.', 'normativa', SOURCES);
      expect(result).toEqual({ valid: false, reason: 'ungrounded: "5 años para Brasil"' });
    });

    it('los prompts no ponen normas derogadas como ejemplo', async () => {
      process.env.ANTHROPIC_API_KEY = 'test-key';
      for (const route of ['normativa', 'eligibility'] as const) {
        const invoke = modelReturning({ valid: true, reason: 'ok' });
        await runValidatorAgent('Art. 22.1 CC.', route, SOURCES);
        expect(findRepealedNorms(sentPrompt(invoke))).toEqual([]);
      }
    });
  });
});
