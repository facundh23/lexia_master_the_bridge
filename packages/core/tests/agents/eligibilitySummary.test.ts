import { describe, it, expect } from 'vitest';
import { computeEligibility } from '../../src/agents/eligibility/tool.js';
import { formatEligibilitySummary } from '../../src/agents/eligibility/summary.js';

const NOW = new Date('2026-12-07T11:00:00Z');

describe('formatEligibilitySummary', () => {
  it('cumple: estado, fecha desde la que cumple y base legal', () => {
    const summary = formatEligibilitySummary(
      computeEligibility({ countryOrigin: 'colombia', arrivalDate: '2023-06-01', now: NOW }),
    );
    expect(summary).toMatch(/^CUMPLE EL PLAZO desde el 01\/06\/2025/);
    expect(summary).toContain('Base legal: Art. 22.1 CC');
  });

  it('no cumple todavía: da la fecha en que cumplirá', () => {
    const summary = formatEligibilitySummary(
      computeEligibility({ countryOrigin: 'colombia', arrivalDate: '2025-01-07', now: NOW }),
    );
    expect(summary).toMatch(/^NO CUMPLE TODAVÍA — cumple el plazo el 07\/01\/2027/);
    expect(summary).toContain('requisito: 2 años');
  });

  it('residencia irregular: SIN DETERMINAR y el motivo de revisión', () => {
    const summary = formatEligibilitySummary(
      computeEligibility({
        countryOrigin: 'ecuador',
        arrivalDate: '2023-01-01',
        residenceStatus: 'irregular',
        now: NOW,
      }),
    );
    expect(summary).toMatch(/^SIN DETERMINAR/);
    expect(summary).toMatch(/Motivo de revisión: La residencia irregular no computa/);
    expect(summary).not.toMatch(/Faltan \?/);
  });

  it('sin fecha: SIN DETERMINAR con el plazo requerido', () => {
    const summary = formatEligibilitySummary(
      computeEligibility({ countryOrigin: 'marruecos', now: NOW }),
    );
    expect(summary).toMatch(/^SIN DETERMINAR \(requisito: 10 años\)/);
  });

  it('incluye la pregunta de seguimiento cuando la hay', () => {
    const summary = formatEligibilitySummary(
      computeEligibility({ countryOrigin: 'marruecos', arrivalDate: '2023-06-01', now: NOW }),
    );
    expect(summary).toContain('Pregunta de seguimiento:');
    expect(summary).toContain('Eres de origen sefardí');
  });

  it('incluye las notas como viñetas', () => {
    const summary = formatEligibilitySummary(
      computeEligibility({ residenceStatus: 'apatrida', arrivalDate: '2020-01-01', now: NOW }),
    );
    expect(summary).toContain('Notas:');
    expect(summary).toMatch(/• La condición de apátrida no reduce el plazo/);
  });
});
