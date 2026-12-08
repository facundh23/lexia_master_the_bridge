import { z } from 'zod';
import type { LexiaApiClient } from '../apiClient.js';
import { READ_ONLY_TOOL } from './annotations.js';

const VERTICALS = ['nacionalidad_residencia'] as const;

export function createSearchCorpusTool(client: LexiaApiClient) {
  return {
    name: 'search_corpus_with_citations' as const,
    description:
      'Busca en el corpus legal de Lexia (BOE, Código Civil, instrucciones DGRN) y devuelve respuesta con citas legales. Usar para responder consultas normativas de clientes.',
    inputSchema: {
      query: z.string().describe('Consulta en lenguaje natural sobre normativa de extranjería'),
      vertical: z
        .enum(VERTICALS)
        .default('nacionalidad_residencia')
        .describe('Vertical: nacionalidad_residencia'),
    },
    annotations: READ_ONLY_TOOL,
    async execute(input: { query: string; vertical?: string }) {
      const result = await client.post<{
        response: string;
        citations: string[];
        blocked: boolean;
        aiGenerated: boolean;
      }>('/api/mcp/search', input);
      const citationsText =
        result.citations.length > 0 ? `\n\nCitas: ${result.citations.join(', ')}` : '';
      return {
        content: [{ type: 'text' as const, text: `${result.response}${citationsText}` }],
        // AI Act art. 50.2: marca legible por máquina del texto generado por un LLM.
        _meta: { 'lexia/aiGenerated': result.aiGenerated },
      };
    },
  };
}
