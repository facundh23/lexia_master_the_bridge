import type { EligibilityResult } from './tool.js';

/** YYYY-MM-DD → DD/MM/YYYY. */
function toSpanishDate(isoDate: string): string {
  const [year, month, day] = isoDate.split('-');
  return `${day}/${month}/${year}`;
}

function yearsLabel(years: number): string {
  return years === 1 ? '1 año' : `${years} años`;
}

/**
 * Resumen en texto del cálculo, para superficies sin LLM (canal MCP de profesionales).
 * Tres estados: cumple, no cumple todavía y sin determinar (sin fecha, fecha inválida o residencia irregular).
 */
export function formatEligibilitySummary(result: EligibilityResult): string {
  const required = `requisito: ${yearsLabel(result.yearsRequired)}`;

  let status: string;
  if (result.isEligible === true && result.eligibleFrom) {
    status = `CUMPLE EL PLAZO desde el ${toSpanishDate(result.eligibleFrom)} (${required}).`;
  } else if (result.isEligible === false && result.eligibleFrom) {
    status = `NO CUMPLE TODAVÍA — cumple el plazo el ${toSpanishDate(result.eligibleFrom)} (${required}).`;
  } else {
    status = `SIN DETERMINAR (${required}).`;
  }

  const sections = [status, `Base legal: ${result.legalBasis}`];

  if (result.reviewReason) sections.push(`Motivo de revisión: ${result.reviewReason}`);
  if (result.followUpQuestion)
    sections.push(`Pregunta de seguimiento:\n${result.followUpQuestion}`);
  if (result.notes.length > 0) {
    sections.push(`Notas:\n${result.notes.map((note) => `• ${note}`).join('\n')}`);
  }

  return sections.join('\n\n');
}
