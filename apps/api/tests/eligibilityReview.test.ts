import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { createDb, schema } from '@lexia/db';
import { and, eq, inArray } from 'drizzle-orm';
import { upsertEligibilityReview } from '@lexia/core';

// Derivación automática de eligibility (SPEC 04, paso 5): dedupe contra Postgres real.
const db = createDb(process.env.DATABASE_URL ?? '');
const stamp = Date.now();
const userId = `elig-review-${stamp}`;

async function requestsOf(conversationId: string) {
  return db
    .select()
    .from(schema.humanReviewRequests)
    .where(eq(schema.humanReviewRequests.conversationId, conversationId));
}

async function newConversation(): Promise<string> {
  const [row] = await db
    .insert(schema.conversations)
    .values({ userId, title: 'eligibility review test' })
    .returning({ id: schema.conversations.id });
  return row!.id;
}

describe('upsertEligibilityReview', () => {
  beforeAll(async () => {
    await db.insert(schema.users).values({ id: userId, email: `${userId}@lexia.local`, name: 'R' });
  });

  afterAll(async () => {
    await db
      .delete(schema.auditLog)
      .where(
        and(
          eq(schema.auditLog.targetId, userId),
          eq(schema.auditLog.action, 'request_human_review'),
        ),
      );
    await db.delete(schema.users).where(inArray(schema.users.id, [userId]));
  });

  it('crea una solicitud pending y devuelve su id', async () => {
    const conversationId = await newConversation();
    const id = await upsertEligibilityReview({ userId, conversationId, reason: 'motivo A' });

    const rows = await requestsOf(conversationId);
    expect(rows).toHaveLength(1);
    expect(rows[0]!.id).toBe(id);
    expect(rows[0]!.status).toBe('pending');
    expect(rows[0]!.reason).toBe('motivo A');
  });

  it('con una pending en la misma conversación, actualiza la razón en vez de duplicar', async () => {
    const conversationId = await newConversation();
    const first = await upsertEligibilityReview({ userId, conversationId, reason: 'motivo A' });
    const second = await upsertEligibilityReview({ userId, conversationId, reason: 'motivo B' });

    const rows = await requestsOf(conversationId);
    expect(rows).toHaveLength(1);
    expect(second).toBe(first);
    expect(rows[0]!.reason).toBe('motivo B');
  });

  it('si la anterior ya está en revisión, crea una nueva y no toca la que se revisa', async () => {
    const conversationId = await newConversation();
    const first = await upsertEligibilityReview({ userId, conversationId, reason: 'motivo A' });
    await db
      .update(schema.humanReviewRequests)
      .set({ status: 'in_review' })
      .where(eq(schema.humanReviewRequests.id, first!));

    const second = await upsertEligibilityReview({ userId, conversationId, reason: 'motivo B' });

    const rows = await requestsOf(conversationId);
    expect(rows).toHaveLength(2);
    expect(second).not.toBe(first);
    expect(rows.find((r) => r.id === first)!.reason).toBe('motivo A');
  });

  it('las conversaciones no comparten solicitud', async () => {
    const convA = await newConversation();
    const convB = await newConversation();
    const a = await upsertEligibilityReview({ userId, conversationId: convA, reason: 'A' });
    const b = await upsertEligibilityReview({ userId, conversationId: convB, reason: 'B' });
    expect(a).not.toBe(b);
  });

  it('registra la derivación en el audit log con la identidad de eligibility', async () => {
    const conversationId = await newConversation();
    const id = await upsertEligibilityReview({ userId, conversationId, reason: 'motivo' });

    const logs = await db
      .select()
      .from(schema.auditLog)
      .where(
        and(
          eq(schema.auditLog.targetId, userId),
          eq(schema.auditLog.action, 'request_human_review'),
        ),
      );
    const entry = logs.find((l) => (l.details as { requestId?: string }).requestId === id);
    expect(entry?.actorId).toBe('agent:eligibility:v1');
  });

  it('si la base falla devuelve null y no lanza', async () => {
    const result = await upsertEligibilityReview({
      userId,
      conversationId: 'no-es-un-uuid',
      reason: 'motivo',
    });
    expect(result).toBeNull();
  });
});
