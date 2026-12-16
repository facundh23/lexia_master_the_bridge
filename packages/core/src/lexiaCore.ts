import { judgeInput, prepareInput } from './guardrails/input/index.js';
import { triageQuery } from './agents/orchestrator/triage.js';
import { runOutputPipeline } from './guardrails/output/index.js';
import { runOrchestrator } from './agents/orchestrator/index.js';
import { startTrace } from './observability/langfuse.js';
import {
  CRISIS_OUT_OF_SCOPE_RESPONSE,
  CRISIS_RESOURCES_BLOCK,
} from './guardrails/input/crisisDetector.js';
import {
  detectCrisisWithModel,
  type CrisisDetection,
} from './guardrails/input/llmCrisisClassifier.js';
import { logAgentAction } from './nhi/auditLogger.js';
import { AGENT_IDENTITIES } from './nhi/agentIdentities.js';
import type { BlockReason } from './guardrails/input/index.js';
import type { CaseData, Route, StreamStatus } from './agents/orchestrator/state.js';
import { createDb } from '@lexia/db';
import { checkBudget, recordUsage } from './budget/tokenBudget.js';
import { getActiveCcseAttempt } from './agents/ccse/agent.js';
import { upsertEligibilityReview } from './tools/requestHumanReview.js';
import { DERIVED_NOTICE, RECOMMENDATION_NOTICE } from './agents/eligibility/reviewNotice.js';
import type { OrchestratorOutput } from './agents/orchestrator/state.js';

let _coreDb: ReturnType<typeof createDb> | null = null;
function getCoreDb() {
  if (!_coreDb && process.env.DATABASE_URL) _coreDb = createDb(process.env.DATABASE_URL);
  return _coreDb;
}

const CANNED_RESPONSES: Record<BlockReason, string> = {
  jailbreak_attempt:
    'Lo siento, no puedo procesar esa solicitud. Estoy diseñado para ayudarte con información sobre la nacionalidad española por residencia. ¿Tienes alguna pregunta sobre ese tema?\n\n---\nℹ️ *Lexia es un asistente informativo. NO sustituye el asesoramiento jurídico de un abogado o gestor habilitado.*',
  pii_detected:
    'He detectado información personal sensible en tu mensaje. He eliminado esos datos antes de procesarlo. Por favor, evita incluir documentos de identidad, números de cuenta u otra información personal en tus consultas.\n\n---\nℹ️ *Lexia es un asistente informativo. NO sustituye el asesoramiento jurídico de un abogado o gestor habilitado.*',
  special_category_detected:
    'He detectado información de categoría especial en tu consulta. Por protección de tus datos, no persisto esta información. Por favor, reformula tu pregunta sin incluir datos sensibles de identidad personal.\n\n---\nℹ️ *Lexia es un asistente informativo. NO sustituye el asesoramiento jurídico de un abogado o gestor habilitado.*',
  budget_exceeded:
    'Has alcanzado el límite gratuito de consultas para este mes (50.000 tokens). Tu cuota se restablecerá el primer día del próximo mes.\n\n---\nℹ️ *Lexia es un asistente informativo. NO sustituye el asesoramiento jurídico de un abogado o gestor habilitado.*',
};

/**
 * Dato de la base para el triage: ¿el usuario tiene un simulacro CCSE con preguntas pendientes?
 * Si la consulta falla se asume que no: el flag solo orienta el enrutado y no debe tumbar el chat.
 */
/**
 * Revisión humana de eligibility (SPEC 04): si el cálculo mostrado trae `reviewReason`, se registra
 * la solicitud y se añade el aviso. Va después del output pipeline y antes de emitir.
 * Solo dice "registrada" si la solicitud se guardó de verdad.
 */
async function withEligibilityReview(
  output: { text: string; hadLegalAdvice?: boolean },
  orchestratorResult: OrchestratorOutput,
  input: LexiaCoreInput,
): Promise<string> {
  const response = output.text;
  const reason = orchestratorResult.eligibility?.reviewReason;
  // Si el detector de asesoramiento legal reemplazó la respuesta, el usuario no vio el cálculo.
  if (!reason || output.hadLegalAdvice) return response;

  const requestId = input.conversationId
    ? await upsertEligibilityReview({
        userId: input.userId,
        conversationId: input.conversationId,
        reason,
      })
    : null;

  const notice = requestId ? DERIVED_NOTICE : RECOMMENDATION_NOTICE;
  // El motivo es texto fijo y verificado (p. ej., el arraigo con dos años). Si el agente
  // lo recortó o lo parafraseó, se añade entero: el dato no puede depender del LLM.
  const withReason = response.includes(reason) ? response : `${response}\n\n${reason}`;
  return `${withReason}\n\n${notice}`;
}

async function hasActiveCcseAttempt(userId: string): Promise<boolean> {
  try {
    const active = await getActiveCcseAttempt(userId);
    return active?.nextQuestion != null;
  } catch (err) {
    console.error('[lexiaCore] getActiveCcseAttempt error:', String(err));
    return false;
  }
}

/**
 * El triage arranca a la vez que el juez de jailbreak (SPEC 12): solo clasifica y no ejecuta
 * nada. El orquestador lo espera cuando el juez ya aprobó; si el juez bloquea, se descarta.
 */
function startTriage(input: LexiaCoreInput, content: string) {
  const activeCcse = hasActiveCcseAttempt(input.userId);
  const triage = activeCcse.then((active) =>
    triageQuery({
      content,
      conversationHistory: input.conversationHistory,
      userId: input.userId,
      vertical: input.vertical,
      caseData: input.caseData,
      hasActiveCcseAttempt: active,
    }),
  );
  // Si el juez bloquea, nadie espera al triage: sin esto, un fallo suyo quedaría sin gestionar.
  triage.catch(() => {});
  return { activeCcse, triage };
}

export interface LexiaCoreInput {
  content: string;
  conversationHistory: Array<{ role: 'user' | 'assistant'; content: string }>;
  userId: string;
  vertical: string;
  caseData?: CaseData;
  /** Conversación del mensaje. Sin ella no se crean solicitudes de revisión (no habría qué revisar). */
  conversationId?: string;
  /** Salta el triage y ejecuta esta ruta. Solo lo usa el canal MCP de búsqueda (SPEC 05). */
  forcedRoute?: 'normativa';
}

export interface LexiaCoreResult {
  response: string;
  blocked: boolean;
  blockReason?: BlockReason;
  citations: string[];
  route?: Route;
  traceId?: string;
  /**
   * AI Act art. 50.2: la respuesta contiene texto de un LLM. `false` en los textos fijos
   * (bloqueos, presupuesto, rechazo del validator, fuera de ámbito, asesoramiento reemplazado).
   */
  aiGenerated: boolean;
}

/**
 * Antepone el bloque de recursos si hay crisis (SPEC 09). Fuera de ámbito, el "tu pregunta está
 * fuera del ámbito" suena a rechazo debajo del bloque: se cambia por un texto fijo empático.
 */
async function withCrisis(
  result: LexiaCoreResult,
  crisis: CrisisDetection,
  userId: string,
): Promise<void> {
  if (!crisis.hasCrisis) return;
  const body = result.route === 'out_of_scope' ? CRISIS_OUT_OF_SCOPE_RESPONSE : result.response;
  result.response = CRISIS_RESOURCES_BLOCK + body;
  await logAgentAction({
    agentId: AGENT_IDENTITIES.crisisDetector.id,
    action: 'escalation_risk',
    userId,
    traceId: result.traceId,
    scopeUsed: 'read:input',
    details: { crisisType: crisis.crisisType, detectedBy: crisis.detectedBy },
  });
}

export async function runLexiaCoreStream(
  input: LexiaCoreInput,
  onToken: (token: string) => void,
  onStatus?: (status: StreamStatus) => void,
): Promise<LexiaCoreResult> {
  const trace = await startTrace({
    userId: input.userId,
    vertical: input.vertical,
  });

  const coreDb = getCoreDb();
  if (coreDb) {
    const budget = await checkBudget(input.userId, coreDb);
    if (!budget.allowed) {
      onToken(CANNED_RESPONSES.budget_exceeded);
      trace.end({ response: 'budget_exceeded', route: 'blocked', citations: [] });
      return {
        response: CANNED_RESPONSES.budget_exceeded,
        blocked: true,
        aiGenerated: false,
        blockReason: 'budget_exceeded',
        citations: [],
        traceId: trace.traceId,
      };
    }
  }

  // En paralelo con los guardrails y el orquestador: el modelo no suma latencia (SPEC 09).
  const crisisPromise = detectCrisisWithModel(input.content);

  const prepared = prepareInput(input.content);
  // Con ruta fija (MCP) no hay triage; con una palabra bloqueada no hace falta.
  const early =
    prepared.keywordBlocked || input.forcedRoute
      ? undefined
      : startTriage(input, prepared.sanitized);

  const guardSpan = trace.span('input_guardrails');
  const inputResult = await judgeInput(prepared);
  guardSpan.end({ blocked: inputResult.blocked, hadPII: (inputResult as any).hadPII });
  trace.setInput(inputResult.sanitized);

  if (inputResult.blocked) {
    const cannedResponse = CANNED_RESPONSES[inputResult.reason!];
    onToken(cannedResponse);
    trace.end({ response: 'blocked', route: 'blocked', citations: [] });
    return {
      response: cannedResponse,
      blocked: true,
      aiGenerated: false,
      blockReason: inputResult.reason,
      citations: [],
      traceId: trace.traceId,
    };
  }

  const orchSpan = trace.span('orchestrator');
  const orchestratorResult = await runOrchestrator(
    {
      content: inputResult.sanitized,
      conversationHistory: input.conversationHistory,
      userId: input.userId,
      vertical: input.vertical,
      caseData: input.caseData,
      // El flag solo sirve al triage: con ruta fija no se consulta la base.
      hasActiveCcseAttempt: early ? await early.activeCcse : false,
      ...(early && { triage: early.triage }),
      ...(input.forcedRoute && { forcedRoute: input.forcedRoute }),
    },
    { onStatus },
  );
  orchSpan.end({
    route: orchestratorResult.route,
    citationsCount: orchestratorResult.citations.length,
  });

  const outputResult = runOutputPipeline(orchestratorResult.response);

  const finalResult: LexiaCoreResult = {
    response: await withEligibilityReview(outputResult, orchestratorResult, input),
    blocked: false,
    // El detector de asesoramiento legal sustituye la respuesta por un texto fijo.
    aiGenerated: orchestratorResult.aiGenerated && !outputResult.hadLegalAdvice,
    citations:
      outputResult.citations.length > 0 ? outputResult.citations : orchestratorResult.citations,
    route: orchestratorResult.route,
    traceId: trace.traceId,
  };

  await withCrisis(finalResult, await crisisPromise, input.userId);

  // Se emite el texto final (validado, con guardrails de salida y crisis aplicados) una sola vez
  onToken(finalResult.response);

  if (coreDb) {
    const estimatedTokens = Math.ceil((input.content.length + finalResult.response.length) / 4);
    await recordUsage(input.userId, estimatedTokens, coreDb).catch(() => {});
  }

  trace.end({
    response: finalResult.response,
    route: finalResult.route ?? 'unknown',
    citations: finalResult.citations,
  });

  return finalResult;
}

export async function runLexiaCore(input: LexiaCoreInput): Promise<LexiaCoreResult> {
  const trace = await startTrace({
    userId: input.userId,
    vertical: input.vertical,
  });

  // Budget check — antes de cualquier procesamiento
  const coreDb = getCoreDb();
  if (coreDb) {
    const budget = await checkBudget(input.userId, coreDb);
    if (!budget.allowed) {
      trace.end({ response: 'budget_exceeded', route: 'blocked', citations: [] });
      return {
        response: CANNED_RESPONSES.budget_exceeded,
        blocked: true,
        aiGenerated: false,
        blockReason: 'budget_exceeded',
        citations: [],
        traceId: trace.traceId,
      };
    }
  }

  // Sobre el texto original (antes de redactar PII) y en paralelo con el resto (SPEC 09).
  const crisisPromise = detectCrisisWithModel(input.content);

  const prepared = prepareInput(input.content);
  // Con ruta fija (MCP) no hay triage; con una palabra bloqueada no hace falta.
  const early =
    prepared.keywordBlocked || input.forcedRoute
      ? undefined
      : startTriage(input, prepared.sanitized);

  const guardSpan = trace.span('input_guardrails');
  const inputResult = await judgeInput(prepared);
  guardSpan.end({ blocked: inputResult.blocked, hadPII: (inputResult as any).hadPII });
  trace.setInput(inputResult.sanitized);

  if (inputResult.blocked) {
    const result = {
      response: CANNED_RESPONSES[inputResult.reason!],
      blocked: true,
      aiGenerated: false,
      blockReason: inputResult.reason,
      citations: [],
      traceId: trace.traceId,
    };
    trace.end({ response: 'blocked', route: 'blocked', citations: [] });
    return result;
  }

  const orchSpan = trace.span('orchestrator');
  const orchestratorResult = await runOrchestrator({
    content: inputResult.sanitized,
    conversationHistory: input.conversationHistory,
    userId: input.userId,
    vertical: input.vertical,
    caseData: input.caseData,
    // El flag solo sirve al triage: con ruta fija no se consulta la base.
    hasActiveCcseAttempt: early ? await early.activeCcse : false,
    ...(early && { triage: early.triage }),
    ...(input.forcedRoute && { forcedRoute: input.forcedRoute }),
  });
  orchSpan.end({
    route: orchestratorResult.route,
    citationsCount: orchestratorResult.citations.length,
  });

  const outputResult = runOutputPipeline(orchestratorResult.response);

  const finalResult: LexiaCoreResult = {
    response: await withEligibilityReview(outputResult, orchestratorResult, input),
    blocked: false,
    // El detector de asesoramiento legal sustituye la respuesta por un texto fijo.
    aiGenerated: orchestratorResult.aiGenerated && !outputResult.hadLegalAdvice,
    citations:
      outputResult.citations.length > 0 ? outputResult.citations : orchestratorResult.citations,
    route: orchestratorResult.route,
    traceId: trace.traceId,
  };

  await withCrisis(finalResult, await crisisPromise, input.userId);

  // Record token usage (approx: chars / 4 ≈ tokens)
  if (coreDb) {
    const estimatedTokens = Math.ceil((input.content.length + finalResult.response.length) / 4);
    await recordUsage(input.userId, estimatedTokens, coreDb).catch(() => {});
  }

  trace.end({
    response: finalResult.response,
    route: finalResult.route ?? 'unknown',
    citations: finalResult.citations,
  });

  return finalResult;
}
