import type { TriageOutput } from './triage.js';
import type { EligibilityResult } from '../eligibility/tool.js';

export type Route = 'normativa' | 'eligibility' | 'ccse' | 'out_of_scope';

export interface CaseData {
  countryOrigin?: string;
  arrivalDate?: string;
  residenceStatus?: string;
  hasChildren?: boolean;
}

export interface OrchestratorInput {
  content: string;
  userId: string;
  vertical: string;
  conversationHistory: Array<{ role: 'user' | 'assistant'; content: string }>;
  caseData?: CaseData;
  /** Dato de la base (no del LLM): el usuario tiene un simulacro CCSE con preguntas pendientes. */
  hasActiveCcseAttempt?: boolean;
  /** Salta el triage y ejecuta esta ruta. Solo lo usa el canal MCP de búsqueda (SPEC 05). */
  forcedRoute?: 'normativa';
  /**
   * Triage ya en marcha: lexiaCore lo arranca a la vez que el juez de jailbreak (SPEC 12) y el
   * orquestador lo espera aquí. Sin él, el orquestador llama al triage.
   */
  triage?: Promise<TriageOutput>;
}

export interface OrchestratorOutput {
  response: string;
  citations: string[];
  route: Route;
  /**
   * La respuesta es texto de un LLM (AI Act art. 50.2). `false` en los textos fijos:
   * fuera de ámbito, rechazo del validator o error del triage.
   */
  aiGenerated: boolean;
  /** Solo en la ruta eligibility, y solo si se muestra la respuesta que produjo este cálculo. */
  eligibility?: EligibilityResult;
}

export type StreamStatus =
  | 'analyzing'
  | 'searching'
  | 'evaluating'
  | 'validating'
  | 'retrying'
  | 'practicing';

export interface OrchestratorHooks {
  onStatus?: (status: StreamStatus) => void;
}
