import { triageQuery } from './triage.js';
import { runNormativaAgent } from '../normativa/agent.js';
import { runEligibilityAgent } from '../eligibility/agent.js';
import { runValidatorAgent } from '../validator/index.js';
import { runCcseAgent } from '../ccse/chatAgent.js';
import { logAgentAction } from '../../nhi/auditLogger.js';
import { AGENT_IDENTITIES } from '../../nhi/agentIdentities.js';
import type {
  OrchestratorHooks,
  OrchestratorInput,
  OrchestratorOutput,
  StreamStatus,
} from './state.js';

const OUT_OF_SCOPE_RESPONSE =
  'Lo siento, tu pregunta está fuera del ámbito de información de Lexia. Estoy especializado en la obtención de la nacionalidad española por residencia. Para otras consultas migratorias te recomiendo contactar con CEAR (cear.es), Cruz Roja o un abogado especializado en extranjería.\n\n---\nℹ️ *Lexia es un asistente informativo. NO sustituye el asesoramiento jurídico de un abogado o gestor habilitado.*';

const VALIDATOR_REJECTION_RESPONSE =
  'No puedo proporcionar esa información de forma adecuada en este momento. Para consultas sobre la nacionalidad española por residencia, te recomiendo revisar el portal del Ministerio de Justicia (mjusticia.gob.es) o consultar con un abogado especializado en extranjería.\n\n---\nℹ️ *Lexia es un asistente informativo. NO sustituye el asesoramiento jurídico de un abogado o gestor habilitado.*';

/**
 * Ruta normativa: agente → validator → un reintento con recordatorio de cita (y la corrección
 * fija si el rechazo fue determinista, SPEC 10) → rechazo fail-secure.
 * La usan el triage y la ruta fija del canal MCP, para que los dos ejecuten el mismo código.
 */
async function runNormativaRoute(
  input: OrchestratorInput,
  query: string,
  onStatus?: (status: StreamStatus) => void,
): Promise<OrchestratorOutput> {
  onStatus?.('searching');
  const result = await runNormativaAgent({
    content: query,
    conversationHistory: input.conversationHistory,
    userId: input.userId,
    vertical: input.vertical,
  });
  console.log('[orchestrator:normativa] response:', result.response.slice(0, 200));
  onStatus?.('validating');
  const validation = await runValidatorAgent(result.response, 'normativa', result.sources);
  console.log(
    '[orchestrator:normativa] validation result:',
    validation.valid,
    '—',
    validation.reason,
  );
  if (validation.valid) {
    return {
      response: result.response,
      citations: result.citations,
      route: 'normativa',
      aiGenerated: true,
    };
  }

  console.log('[orchestrator:normativa] retrying with citation reminder...');
  onStatus?.('retrying');
  const retry = await runNormativaAgent({
    content: query,
    conversationHistory: input.conversationHistory,
    userId: input.userId,
    vertical: input.vertical,
    forceRetryWithCitationReminder: true,
    // Solo los rechazos deterministas traen corrección: el motivo del modelo no entra al prompt.
    retryCorrection: validation.correction,
  });
  onStatus?.('validating');
  const validation2 = await runValidatorAgent(retry.response, 'normativa', retry.sources);
  if (!validation2.valid) {
    console.log('[orchestrator:normativa] retry also failed:', validation2.reason);
    return {
      response: VALIDATOR_REJECTION_RESPONSE,
      citations: [],
      route: 'normativa',
      aiGenerated: false,
    };
  }
  return {
    response: retry.response,
    citations: retry.citations,
    route: 'normativa',
    aiGenerated: true,
  };
}

export async function runOrchestrator(
  input: OrchestratorInput,
  hooks: OrchestratorHooks = {},
): Promise<OrchestratorOutput> {
  const { onStatus } = hooks;
  // Canal MCP: la tool ya dice qué ruta quiere; sin triage ni subQuery (SPEC 05).
  if (input.forcedRoute === 'normativa') return runNormativaRoute(input, input.content, onStatus);

  onStatus?.('analyzing');
  let triage: Awaited<ReturnType<typeof triageQuery>>;
  try {
    triage = await (input.triage ?? triageQuery(input));
  } catch (err) {
    console.error('[orchestrator] triage error:', String(err));
    return {
      response: VALIDATOR_REJECTION_RESPONSE,
      citations: [],
      route: 'normativa',
      aiGenerated: false,
    };
  }

  // Aquí y no en triageQuery: si el juez de jailbreak bloquea, el triage que arrancó en
  // paralelo se descarta y no queda en la auditoría (SPEC 12).
  await logAgentAction({
    agentId: AGENT_IDENTITIES.planner.id,
    action: 'triage_query',
    userId: input.userId,
    scopeUsed: 'read:user_context,read:conversation_history',
    details: { route: triage.route, hasActiveCcseAttempt: input.hasActiveCcseAttempt ?? false },
  });

  switch (triage.route) {
    case 'normativa':
      return runNormativaRoute(input, triage.subQuery, onStatus);

    case 'eligibility': {
      onStatus?.('evaluating');
      const result = await runEligibilityAgent({
        content: triage.subQuery,
        userId: input.userId,
        caseData: input.caseData,
        conversationHistory: input.conversationHistory,
      });
      onStatus?.('validating');
      const validation = await runValidatorAgent(result.response, 'eligibility', result.sources);
      if (!validation.valid) {
        console.log('[orchestrator:eligibility] retrying with citation reminder...');
        onStatus?.('retrying');
        const retry = await runEligibilityAgent({
          content: triage.subQuery,
          userId: input.userId,
          caseData: input.caseData,
          conversationHistory: input.conversationHistory,
          forceRetryWithCitationReminder: true,
          retryCorrection: validation.correction,
        });
        onStatus?.('validating');
        const validation2 = await runValidatorAgent(retry.response, 'eligibility', retry.sources);
        if (!validation2.valid) {
          console.log('[orchestrator:eligibility] retry also failed:', validation2.reason);
          return {
            response: VALIDATOR_REJECTION_RESPONSE,
            citations: [],
            route: 'eligibility',
            aiGenerated: false,
          };
        }
        return {
          response: retry.response,
          citations: retry.citations,
          route: 'eligibility',
          aiGenerated: true,
          ...(retry.eligibility && { eligibility: retry.eligibility }),
        };
      }
      return {
        response: result.response,
        citations: result.citations,
        route: 'eligibility',
        aiGenerated: true,
        ...(result.eligibility && { eligibility: result.eligibility }),
      };
    }

    case 'ccse': {
      // Sin validator: no es asesoramiento legal y los datos del simulacro salen de la base
      // (lo garantiza el guard de agents/ccse/responseGuard.ts). El output pipeline sí se aplica.
      // Se pasa el mensaje original y no el subQuery, para que un "b" no llegue reformulado.
      onStatus?.('practicing');
      const result = await runCcseAgent({
        content: input.content,
        userId: input.userId,
        conversationHistory: input.conversationHistory,
      });
      return {
        response: result.response,
        citations: result.citations,
        route: 'ccse',
        aiGenerated: true,
      };
    }

    case 'out_of_scope':
    default:
      return {
        response: OUT_OF_SCOPE_RESPONSE,
        citations: [],
        route: 'out_of_scope',
        aiGenerated: false,
      };
  }
}
