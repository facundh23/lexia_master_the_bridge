/**
 * Mensaje del reintento tras un rechazo del validador: la pregunta, el recordatorio de cita y,
 * si el rechazo fue determinista, la corrección fija con el dato verificado (SPEC 10).
 */
export function retryContent(content: string, reminder: string, correction?: string): string {
  const parts = [content, reminder];
  if (correction) parts.push(correction);
  return parts.join('\n\n');
}
