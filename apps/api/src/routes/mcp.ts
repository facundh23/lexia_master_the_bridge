import type { FastifyPluginAsync } from 'fastify';
import { createDb, schema } from '@lexia/db';
import {
  runLexiaCore,
  computeEligibility,
  formatEligibilitySummary,
  nacionalidadResidencia,
  SPECIAL_CIRCUMSTANCES,
} from '@lexia/core';
import { requirePat } from '../middleware/requirePat.js';
import { requireProfessional } from '../middleware/requireProfessional.js';
import type { SpecialCircumstance, VerticalDefinition } from '@lexia/core';

const db = createDb(process.env.DATABASE_URL ?? '');

// Helper: audit log con surface='mcp' en cada request
// Ver justificación DEC-6: non-repudiation + segregación de surfaces para compliance
async function logMcpAction(
  userId: string,
  action: string,
  details?: Record<string, unknown>,
): Promise<void> {
  try {
    await db.insert(schema.auditLog).values({
      actorType: 'user',
      actorId: userId,
      surface: 'mcp',
      action,
      details: details ?? {},
    });
  } catch {
    // fail-open: no interrumpir el request si audit log falla
  }
}

const VERTICAL_MANIFESTS: Record<string, VerticalDefinition> = {
  nacionalidad_residencia: nacionalidadResidencia,
};

export const mcpRoute: FastifyPluginAsync = async (app) => {
  const auth = { preHandler: [requirePat, requireProfessional] };

  // Tool: search_corpus_with_citations
  // Pasa por el pipeline completo del chat (budget, guardrails, validator, output) con la ruta
  // fijada en normativa: sin triage, una búsqueda no puede abrir un simulacro CCSE (SPEC 05).
  // Un `conversationHistory` en el body se ignora: el historial no puede venir del cliente.
  app.post('/api/mcp/search', auth, async (request, reply) => {
    const body = request.body as { query?: string; vertical?: string } | null;

    const query = body?.query?.trim();
    if (!query) {
      return reply.status(400).send({ error: 'BAD_REQUEST', message: 'query es requerido' });
    }

    const vertical = body?.vertical ?? 'nacionalidad_residencia';
    if (!VERTICAL_MANIFESTS[vertical]) {
      return reply.status(400).send({
        error: 'BAD_REQUEST',
        message: `vertical debe ser uno de: ${Object.keys(VERTICAL_MANIFESTS).join(', ')}`,
      });
    }

    const result = await runLexiaCore({
      content: query,
      conversationHistory: [],
      userId: request.userId,
      vertical,
      forcedRoute: 'normativa',
    });

    await logMcpAction(request.userId, 'mcp_search', {
      vertical,
      route: result.route,
      blocked: result.blocked,
      blockReason: result.blockReason,
      citationsCount: result.citations.length,
    });

    // Sin traceId: es un dato interno de observabilidad.
    return {
      response: result.response,
      citations: result.citations,
      blocked: result.blocked,
      ...(result.blockReason && { blockReason: result.blockReason }),
      aiGenerated: result.aiGenerated,
      surface: 'mcp',
    };
  });

  // Tool: compute_eligibility
  app.post('/api/mcp/eligibility', auth, async (request, reply) => {
    const body = request.body as {
      countryOrigin?: string;
      arrivalDate?: string;
      residenceStatus?: string;
      specialCircumstance?: string;
    } | null;

    const specialCircumstance = body?.specialCircumstance;
    if (
      specialCircumstance !== undefined &&
      !(SPECIAL_CIRCUMSTANCES as readonly string[]).includes(specialCircumstance)
    ) {
      return reply.status(400).send({
        error: 'BAD_REQUEST',
        message: `specialCircumstance debe ser uno de: ${SPECIAL_CIRCUMSTANCES.join(', ')}`,
      });
    }

    const result = computeEligibility({
      countryOrigin: body?.countryOrigin,
      arrivalDate: body?.arrivalDate,
      residenceStatus: body?.residenceStatus,
      specialCircumstance: specialCircumstance as SpecialCircumstance | undefined,
    });

    await logMcpAction(request.userId, 'mcp_eligibility', {
      specialCase: result.specialCase,
      isEligible: result.isEligible,
      hasReviewReason: Boolean(result.reviewReason),
    });

    return { ...result, summary: formatEligibilitySummary(result), surface: 'mcp' };
  });

  // Tool: get_procedure_requirements
  app.get('/api/mcp/procedure/:vertical/requirements', auth, async (request, reply) => {
    const { vertical } = request.params as { vertical: string };

    const manifest = VERTICAL_MANIFESTS[vertical];
    if (!manifest) {
      return reply
        .status(404)
        .send({ error: 'NOT_FOUND', message: `Vertical '${vertical}' no encontrado` });
    }

    await logMcpAction(request.userId, 'mcp_requirements', { vertical });

    return {
      surface: 'mcp',
      vertical: manifest.slug,
      name: manifest.name,
      requirements: {
        intakeFields: manifest.intake.fields,
        corpusSources: manifest.corpus.sources,
        reminders: manifest.reminders,
      },
    };
  });
};
