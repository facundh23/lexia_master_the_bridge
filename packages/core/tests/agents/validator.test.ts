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

describe('runValidatorAgent', () => {
  it('validates a compliant response', async () => {
    process.env.ANTHROPIC_API_KEY = 'test-key';
    const response = 'Según el Art. 22 del Código Civil, necesitas 10 años de residencia.';
    const result = await runValidatorAgent(response, 'normativa');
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
    const result = await runValidatorAgent('Necesitas residir en España.', 'normativa');
    expect(result.valid).toBe(false);
    expect(result.reason).toBe('no_citations_found');
  });

  it('skips validation for out_of_scope route', async () => {
    process.env.ANTHROPIC_API_KEY = 'test-key';
    const result = await runValidatorAgent('Lo siento, está fuera del ámbito.', 'out_of_scope');
    expect(result.valid).toBe(true);
    expect(result.reason).toBe('skipped');
  });

  it('fails-open when API key is missing', async () => {
    const original = process.env.ANTHROPIC_API_KEY;
    delete process.env.ANTHROPIC_API_KEY;
    const result = await runValidatorAgent('cualquier respuesta', 'normativa');
    expect(result.valid).toBe(true);
    process.env.ANTHROPIC_API_KEY = original;
  });

  it('skips validation for the ccse route without calling the model', async () => {
    process.env.ANTHROPIC_API_KEY = 'test-key';
    vi.mocked(ChatAnthropic).mockClear();
    const result = await runValidatorAgent('¡Correcto! La respuesta es 1978.', 'ccse');
    expect(result).toEqual({ valid: true, reason: 'skipped' });
    expect(ChatAnthropic).not.toHaveBeenCalled();
  });

  it('uses the eligibility prompt for the eligibility route', async () => {
    process.env.ANTHROPIC_API_KEY = 'test-key';
    const invoke = vi.fn().mockResolvedValue({ valid: true, reason: 'ok' });
    vi.mocked(ChatAnthropic).mockImplementationOnce(
      () => ({ withStructuredOutput: vi.fn().mockReturnValue({ invoke }) }) as never,
    );
    await runValidatorAgent('Según el Art. 22.1 CC, en tu caso ya cumples.', 'eligibility');
    const sent = JSON.stringify(invoke.mock.calls[0]![0]);
    expect(sent).toContain('eligibility evaluation');
  });

  // Una ruta sin prompt configurado es un bug de configuración: debe verse como error,
  // no disfrazarse de rechazo fail-secure ni recibir en silencio el prompt de normativa.
  it('throws for an unknown route instead of returning a fail-secure rejection', async () => {
    process.env.ANTHROPIC_API_KEY = 'test-key';
    await expect(runValidatorAgent('texto', 'asilo' as never)).rejects.toThrow(/asilo/);
  });

  it('throws for an unknown route even without API key', async () => {
    const original = process.env.ANTHROPIC_API_KEY;
    delete process.env.ANTHROPIC_API_KEY;
    await expect(runValidatorAgent('texto', 'asilo' as never)).rejects.toThrow(/asilo/);
    process.env.ANTHROPIC_API_KEY = original;
  });
});
