import { tool } from '@langchain/core/tools';
import { z } from 'zod';
import type { ChromaClient } from 'chromadb';
import type { EmbeddingClient } from '../../rag/embed.js';
import { retrieveWithACL } from '../../rag/retrieve.js';

export const SEARCH_CORPUS_TOOL_NAME = 'search_corpus';

/** Separa los fragmentos en la salida de la herramienta; el agente lo usa para devolver sources. */
export const FRAGMENT_SEPARATOR = '\n\n---\n\n';

/** Sin fragmentos no hay base para afirmar nada concreto (SPEC 08). */
export const NO_VERIFIED_INFO =
  'No hay información verificada en el corpus para esta consulta. Dile a la persona que no tienes ese dato verificado y remítela a un profesional (abogado o gestor) o al Ministerio de Justicia. No des plazos, artículos, normas ni cifras de memoria.';

/**
 * Fragmentos por búsqueda: el corpus verificado entero mientras sea pequeño (SPEC 10). Con 5,
 * el art. 22.1 quedaba fuera en 7 de 21 preguntas de plazos y el agente respondía de memoria.
 * Un test falla si el corpus semilla supera este número.
 */
export const CORPUS_SEARCH_RESULTS = 15;

export function createSearchCorpusTool(
  chroma: ChromaClient,
  embeddings: EmbeddingClient,
  userId: string,
  vertical: string,
) {
  return tool(
    async ({ query }: { query: string }) => {
      try {
        const results = await retrieveWithACL(chroma, embeddings, query, {
          userId,
          vertical,
          nResults: CORPUS_SEARCH_RESULTS,
        });

        if (results.length === 0) {
          return NO_VERIFIED_INFO;
        }

        return results
          .map((r, i) => {
            const source = r.chunk.sourceUrl
              ? `${r.chunk.sourceType} (${r.chunk.sourceUrl})`
              : r.chunk.sourceType;
            return `[Fragmento ${i + 1} — ${source}]\n${r.chunk.text}`;
          })
          .join(FRAGMENT_SEPARATOR);
      } catch (err) {
        console.error('[search_corpus] error al buscar en Chroma:', String(err));
        return NO_VERIFIED_INFO;
      }
    },
    {
      name: SEARCH_CORPUS_TOOL_NAME,
      description:
        'Busca información legal en el corpus de nacionalidad española por residencia. Úsala para responder cualquier pregunta factual sobre requisitos, plazos, documentación o procedimientos.',
      schema: z.object({
        query: z
          .string()
          .describe('La consulta o tema a buscar. Sé específico para obtener mejores resultados.'),
      }),
    },
  );
}
