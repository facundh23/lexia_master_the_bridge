import { z } from 'zod';
import type { LexiaApiClient } from '../apiClient.js';
import { READ_ONLY_TOOL } from './annotations.js';

// Copia de SPECIAL_CIRCUMSTANCES de @lexia/core: este paquete solo habla con la API por HTTP.
// Si la lista se desincroniza, la API responde 400 con los valores válidos.
const SPECIAL_CIRCUMSTANCES = [
  'born_in_spain',
  'option_not_exercised',
  'spanish_guardianship',
  'married_to_spaniard',
  'widow_of_spaniard',
  'spanish_ancestry',
  'sephardic_origin',
  'none',
] as const;

export function createComputeEligibilityTool(client: LexiaApiClient) {
  return {
    name: 'compute_eligibility' as const,
    description:
      'Calcula si un cliente cumple el plazo de residencia para la nacionalidad española (art. 22 CC). ' +
      'Resultado determinista: cumple, no cumple todavía (con la fecha en que cumplirá) o sin determinar, ' +
      'más la base legal, las notas, una pregunta de seguimiento y un motivo de revisión si los hay.',
    inputSchema: {
      countryOrigin: z
        .string()
        .optional()
        .describe('País de origen (e.g. "argentina", "colombia")'),
      arrivalDate: z
        .string()
        .optional()
        .describe(
          'Fecha de inicio de la residencia legal en España (primera autorización), en ISO 8601 (e.g. "2020-03-15"). No es la fecha de llegada.',
        ),
      residenceStatus: z
        .string()
        .optional()
        .describe(
          'Situación actual: legal, irregular o refugee. La condición de apátrida no reduce el plazo.',
        ),
      specialCircumstance: z
        .enum(SPECIAL_CIRCUMSTANCES)
        .optional()
        .describe(
          'Circunstancia que reduce el plazo: born_in_spain (22.2.a), option_not_exercised (22.2.b), ' +
            'spanish_guardianship (22.2.c), married_to_spaniard (22.2.d), widow_of_spaniard (22.2.e), ' +
            'spanish_ancestry (22.2.f), sephardic_origin (22.1, 2 años) o none si no se da ninguna. Omitir si no se sabe.',
        ),
    },
    annotations: READ_ONLY_TOOL,
    async execute(input: {
      countryOrigin?: string;
      arrivalDate?: string;
      residenceStatus?: string;
      specialCircumstance?: (typeof SPECIAL_CIRCUMSTANCES)[number];
    }) {
      const result = await client.post<{ summary: string }>('/api/mcp/eligibility', input);

      return {
        content: [{ type: 'text' as const, text: result.summary }],
      };
    },
  };
}
