/**
 * AI Act art. 50.1 y 50.5: avisar de que Lexia es una IA de forma clara y distinguible,
 * a más tardar en la primera interacción. Se muestra en la portada y en el registro,
 * antes de crear la cuenta, y el chat lo repite en su primer mensaje.
 */
export function AiNotice() {
  return (
    <p
      role="note"
      className="rounded-md border border-blue-200 bg-blue-50 px-3 py-2 text-sm text-blue-900"
    >
      <strong>Lexia es un sistema de inteligencia artificial.</strong> Sus respuestas las genera un
      modelo de lenguaje a partir de normativa oficial. Son orientativas y no sustituyen el
      asesoramiento de un abogado o gestor habilitado.
    </p>
  );
}
