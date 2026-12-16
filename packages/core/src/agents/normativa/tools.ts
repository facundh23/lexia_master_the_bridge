import type { ChromaClient } from 'chromadb';
import type { EmbeddingClient } from '../../rag/embed.js';
import { retrieveWithACL } from '../../rag/retrieve.js';

/** Separa los fragmentos en el mensaje que recibe el modelo. */
export const FRAGMENT_SEPARATOR = '\n\n---\n\n';

/** Sin fragmentos no hay base para afirmar nada concreto (SPEC 08). */
export const NO_VERIFIED_INFO =
  'No hay información verificada en la normativa para esta consulta. Dile a la persona que no tienes ese dato verificado y remítela a un profesional (abogado o gestor) o al Ministerio de Justicia. No des plazos, artículos, normas ni cifras de memoria.';

/**
 * Fragmentos por búsqueda: el corpus verificado entero mientras sea pequeño (SPEC 10). Con 5,
 * el art. 22.1 quedaba fuera en 7 de 21 preguntas de plazos y el agente respondía de memoria.
 * Un test falla si el corpus semilla supera este número.
 */
export const CORPUS_SEARCH_RESULTS = 15;

/**
 * Busca en el corpus verificado y devuelve los fragmentos numerados con su fuente. El agente la
 * llama antes del modelo (SPEC 12): como devuelve el corpus entero, dejar que el modelo
 * decidiera la búsqueda solo añadía una llamada (~1 s). Sin resultados o con error, devuelve [].
 */
export async function searchCorpus(
  chroma: ChromaClient,
  embeddings: EmbeddingClient,
  query: string,
  options: { userId: string; vertical: string },
): Promise<string[]> {
  try {
    const results = await retrieveWithACL(chroma, embeddings, query, {
      ...options,
      nResults: CORPUS_SEARCH_RESULTS,
    });
    return results.map((r, i) => {
      const source = r.chunk.sourceUrl
        ? `${r.chunk.sourceType} (${r.chunk.sourceUrl})`
        : r.chunk.sourceType;
      // "Fuente" y no "Fragmento": el modelo repetía la palabra al usuario (SPEC 13).
      return `[Fuente ${i + 1} — ${source}]\n${r.chunk.text}`;
    });
  } catch (err) {
    console.error('[searchCorpus] error al buscar en Chroma:', String(err));
    return [];
  }
}
