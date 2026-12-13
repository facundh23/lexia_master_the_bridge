/**
 * Avisos de revisión humana de eligibility (SPEC 04). Texto fijo, escrito en código.
 * No repiten el motivo: lexiaCore lo añade aparte si el agente no lo copió literal, y la solicitud
 * lo guarda para el revisor.
 * Se añaden después del output pipeline, así que no pueden coincidir con LEGAL_ADVICE_PATTERNS
 * (lo comprueba un test): si coincidieran, el detector reemplazaría la respuesta entera.
 */
export const DERIVED_NOTICE =
  '🧑‍⚖️ **Tu consulta quedó registrada para que una persona del equipo de Lexia revise la información.** La revisión no sustituye el asesoramiento de un abogado o gestor de extranjería, que es quien puede valorar tu caso completo.';

/** Sin solicitud guardada (no hay conversación o falló la base): no se afirma una derivación que no existe. */
export const RECOMMENDATION_NOTICE =
  'ℹ️ Para confirmar tu situación, consulta con un abogado o gestor de extranjería.';
