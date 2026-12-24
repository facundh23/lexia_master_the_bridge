import { describe, it, expect, vi, beforeEach } from 'vitest';

const mockSelect = vi.fn();
const mockInsert = vi.fn();
const mockUpdate = vi.fn();
const mockTransaction = vi.fn();

vi.mock('@lexia/db', () => ({
  CCSE_BANK_YEAR: 2027,
  createDb: vi.fn(() => ({
    select: mockSelect,
    insert: mockInsert,
    update: mockUpdate,
    transaction: mockTransaction,
  })),
  schema: {
    ccseQuestions: { id: {}, correctOption: {}, verifiedByHuman: {}, validYear: {} },
    ccseAttempts: { id: {}, userId: {} },
    ccseAttemptQuestions: {},
  },
}));

import { generateCcseQuiz } from '../../src/agents/ccse/agent.js';

describe('generateCcseQuiz', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    delete process.env.DATABASE_URL;
  });

  it('returns empty quiz when DB unavailable', async () => {
    const result = await generateCcseQuiz('user-1', 25);
    expect(result.questions).toHaveLength(0);
    expect(result.attemptId).toBe('');
  });

  it('does not include correctOption in returned questions', async () => {
    process.env.DATABASE_URL = 'postgresql://test';

    const mockQuestions = [
      {
        id: 'q-1',
        questionText: '¿Test?',
        examTask: 1,
        validYear: 2027,
        options: ['A', 'B', 'C'],
        correctOption: 2,
        category: 'constitucion',
        difficulty: 'easy',
        verifiedByHuman: true,
        source: null,
        createdAt: new Date(),
      },
    ];

    mockSelect.mockReturnValue({
      from: vi.fn().mockReturnValue({
        where: vi.fn().mockReturnValue({
          orderBy: vi.fn().mockResolvedValue(mockQuestions),
        }),
      }),
    });

    const txInsert = vi.fn().mockReturnValue({
      values: vi.fn().mockReturnValue({
        returning: vi.fn().mockResolvedValue([{ id: 'attempt-1' }]),
      }),
    });
    mockTransaction.mockImplementation(async (fn: (tx: unknown) => unknown) =>
      fn({ insert: txInsert }),
    );

    const result = await generateCcseQuiz('user-1', 1);
    expect(result.attemptId).toBe('attempt-1');
    expect(result.questions).toHaveLength(1);
    expect((result.questions[0] as Record<string, unknown>)['correctOption']).toBeUndefined();
  });
});
