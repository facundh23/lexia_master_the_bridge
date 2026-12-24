import { boolean, index, integer, json, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import { users } from './auth.js';

export const ccseQuestions = pgTable('ccse_questions', {
  id: uuid('id').primaryKey().defaultRandom(),
  // Identificador en seeds/ccse/questions.json (SPEC 21). Nulo en las anteriores a ese archivo.
  slug: text('slug').unique(),
  // Tarea del examen, de 1 a 5.
  examTask: integer('exam_task'),
  // Año para el que una persona la revisó. El simulacro solo usa las de CCSE_BANK_YEAR.
  validYear: integer('valid_year'),
  questionText: text('question_text').notNull(),
  options: json('options').$type<string[]>().notNull(),
  correctOption: integer('correct_option').notNull(),
  category: text('category').notNull(),
  difficulty: text('difficulty').notNull().default('medium'),
  verifiedByHuman: boolean('verified_by_human').notNull().default(false),
  source: text('source'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const ccseAttempts = pgTable(
  'ccse_attempts',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    // 'exam': simulacro. 'practice': repaso de las preguntas falladas (SPEC 22).
    kind: text('kind').$type<'exam' | 'practice'>().notNull().default('exam'),
    quizSize: integer('quiz_size').notNull().default(25),
    score: integer('score'),
    maxScore: integer('max_score').notNull(),
    durationSeconds: integer('duration_seconds'),
    completedAt: timestamp('completed_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    userIdx: index('ccse_attempts_user_idx').on(table.userId),
  }),
);

export const ccseAttemptQuestions = pgTable(
  'ccse_attempt_questions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    attemptId: uuid('attempt_id')
      .notNull()
      .references(() => ccseAttempts.id, { onDelete: 'cascade' }),
    questionId: uuid('question_id')
      .notNull()
      .references(() => ccseQuestions.id, { onDelete: 'restrict' }),
    // Orden de presentación dentro del intento (0-based). Las filas anteriores a SPEC 03 quedan en 0.
    position: integer('position').notNull().default(0),
    // Copia de la pregunta como la vio la persona: el banco cambia cada año (SPEC 22).
    questionText: text('question_text').notNull(),
    options: json('options').$type<string[]>().notNull(),
    correctOption: integer('correct_option').notNull(),
    category: text('category').notNull(),
    source: text('source'),
    selectedOption: integer('selected_option'),
    isCorrect: boolean('is_correct'),
  },
  (table) => ({
    attemptIdx: index('ccse_attempt_questions_attempt_idx').on(table.attemptId),
  }),
);
