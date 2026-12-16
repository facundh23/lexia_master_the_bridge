import { ChatAnthropic } from '@langchain/anthropic';
import { HumanMessage, SystemMessage } from '@langchain/core/messages';
import { z } from 'zod';
import { strictStructuredOutput } from '../../llm/strictStructuredOutput.js';
import type { OrchestratorInput } from './state.js';
import { logAgentAction } from '../../nhi/auditLogger.js';
import { AGENT_IDENTITIES } from '../../nhi/agentIdentities.js';

const TriageSchema = z.object({
  route: z
    .enum(['normativa', 'eligibility', 'ccse', 'out_of_scope'])
    .describe(
      'normativa: preguntas sobre leyes, procedimientos, documentación, plazos generales. ' +
        'eligibility: el usuario pregunta si YA cumple los requisitos temporales o cuánto le falta. ' +
        'ccse: el usuario quiere practicar con un simulacro del examen CCSE o responde a una pregunta del simulacro. ' +
        'out_of_scope: preguntas no relacionadas con la nacionalidad española por residencia.',
    ),
  subQuery: z
    .string()
    .describe(
      'La consulta del usuario con su intención preservada, ligeramente reformulada para mayor claridad. ' +
        'Si la ruta es ccse, copia el mensaje del usuario sin cambios.',
    ),
});

export type TriageOutput = z.infer<typeof TriageSchema>;

const TRIAGE_SYSTEM_PROMPT = `Eres el enrutador de Lexia. Clasifica la consulta del usuario en una de estas categorías:
- normativa: preguntas sobre requisitos legales, documentación, procedimientos, plazos, leyes (la mayoría de consultas)
- eligibility: el usuario pregunta si ÉL/ELLA ya puede solicitar la nacionalidad o cuánto tiempo le falta específicamente
- ccse: el usuario quiere hacer, empezar, retomar o abandonar un simulacro (test de práctica) del examen CCSE, o responde a una pregunta del simulacro
- out_of_scope: preguntas sin relación con la nacionalidad española por residencia

## Límite entre ccse y normativa
- ccse es practicar el examen. Pedir información sobre el examen es normativa.
- "Quiero hacer un simulacro del CCSE", "ponme un test de práctica", "sigamos con el examen" → ccse
- "¿Qué es el CCSE?", "¿cuánto cuesta el examen CCSE?", "¿dónde me inscribo al CCSE?", "¿quién está exento del CCSE?" → normativa
- Si el usuario tiene un simulacro abierto, una respuesta corta como "b", "la segunda", "1978", "no lo sé", "retomar" o "abandonarlo" → ccse
- Si el usuario tiene un simulacro abierto pero hace una pregunta legal o sobre su caso → normativa o eligibility (el simulacro queda guardado)
- Si el último mensaje del asistente ofrecía empezar un simulacro y el usuario acepta ("sí", "vale", "otro") → ccse

## Respuestas a la pregunta de seguimiento de eligibility
- Si el último mensaje del asistente preguntaba si se da alguno de los supuestos del art. 22.2 (nacimiento en España, matrimonio o viudedad con español/a, tutela, abuelos españoles, origen sefardí…) y el usuario responde, aunque sea corto ("no, ninguno", "sí, estoy casado con una española", "mi abuelo era español") → eligibility

Devuelve la clasificación y la consulta refinada preservando el idioma del usuario.`;

function ccseState(hasActiveCcseAttempt: boolean | undefined): string {
  return hasActiveCcseAttempt
    ? 'Estado (dato del sistema): El usuario tiene un simulacro CCSE abierto con preguntas pendientes.'
    : 'Estado (dato del sistema): El usuario no tiene ningún simulacro CCSE abierto.';
}

export async function triageQuery(input: OrchestratorInput): Promise<TriageOutput> {
  const model = new ChatAnthropic({
    model: process.env.TRIAGE_MODEL ?? 'claude-haiku-4-5-20251001',
    apiKey: process.env.ANTHROPIC_API_KEY,
    temperature: 0,
  });
  const router = strictStructuredOutput(model, TriageSchema, 'triage_route');

  const recentHistory =
    input.conversationHistory.length > 0
      ? `\nContexto reciente: ${input.conversationHistory
          .slice(-2)
          .map((m) => `${m.role}: ${m.content}`)
          .join(' | ')}`
      : '';

  const triage = await router.invoke([
    new SystemMessage(`${TRIAGE_SYSTEM_PROMPT}\n\n${ccseState(input.hasActiveCcseAttempt)}`),
    new HumanMessage(input.content + recentHistory),
  ]);

  await logAgentAction({
    agentId: AGENT_IDENTITIES.planner.id,
    action: 'triage_query',
    userId: input.userId,
    scopeUsed: 'read:user_context,read:conversation_history',
    details: { route: triage.route, hasActiveCcseAttempt: input.hasActiveCcseAttempt ?? false },
  });

  return triage;
}
