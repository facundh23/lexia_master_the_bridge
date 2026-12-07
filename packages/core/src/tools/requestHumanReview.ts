import { createDb, schema } from '@lexia/db';
import { and, desc, eq } from 'drizzle-orm';
import { logAgentAction } from '../nhi/auditLogger.js';
import { AGENT_IDENTITIES } from '../nhi/agentIdentities.js';

let _coreDb: ReturnType<typeof createDb> | null = null;

function getCoreDb() {
  if (!_coreDb && process.env.DATABASE_URL) _coreDb = createDb(process.env.DATABASE_URL);
  return _coreDb;
}

export interface HumanReviewInput {
  userId: string;
  reason: string;
  conversationId?: string;
}

export interface HumanReviewResult {
  requestId: string;
  status: 'pending';
}

export async function requestHumanReview(input: HumanReviewInput): Promise<HumanReviewResult> {
  const db = getCoreDb();
  if (!db) return { requestId: '', status: 'pending' };

  try {
    const rows = await db
      .insert(schema.humanReviewRequests)
      .values({
        userId: input.userId,
        conversationId: input.conversationId,
        reason: input.reason,
        status: 'pending',
      })
      .returning({ id: schema.humanReviewRequests.id });

    return { requestId: rows[0]?.id ?? '', status: 'pending' };
  } catch {
    return { requestId: '', status: 'pending' };
  }
}

export interface EligibilityReviewInput {
  userId: string;
  conversationId: string;
  reason: string;
}

/**
 * Derivación automática de eligibility (SPEC 04). Como mucho una solicitud `pending` por
 * conversación: si ya hay una, se actualiza su razón (el revisor ve la conversación completa);
 * si la última ya está en revisión o resuelta, se crea otra para no cambiar lo que alguien revisa.
 * Devuelve el id de la solicitud, o `null` si no se pudo guardar. Nunca lanza.
 */
export async function upsertEligibilityReview(
  input: EligibilityReviewInput,
): Promise<string | null> {
  const db = getCoreDb();
  if (!db) return null;

  try {
    const t = schema.humanReviewRequests;
    const [pending] = await db
      .select({ id: t.id })
      .from(t)
      .where(
        and(
          eq(t.userId, input.userId),
          eq(t.conversationId, input.conversationId),
          eq(t.status, 'pending'),
        ),
      )
      .orderBy(desc(t.createdAt))
      .limit(1);

    let requestId: string;
    let operation: 'created' | 'updated';
    if (pending) {
      await db.update(t).set({ reason: input.reason }).where(eq(t.id, pending.id));
      requestId = pending.id;
      operation = 'updated';
    } else {
      const [row] = await db
        .insert(t)
        .values({
          userId: input.userId,
          conversationId: input.conversationId,
          reason: input.reason,
          status: 'pending',
        })
        .returning({ id: t.id });
      if (!row) return null;
      requestId = row.id;
      operation = 'created';
    }

    await logAgentAction({
      agentId: AGENT_IDENTITIES.eligibility.id,
      action: 'request_human_review',
      userId: input.userId,
      scopeUsed: 'write:human_review',
      details: { requestId, conversationId: input.conversationId, operation },
    });

    return requestId;
  } catch (err) {
    console.error('[upsertEligibilityReview] error:', String(err));
    return null;
  }
}
