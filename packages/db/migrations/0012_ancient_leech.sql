ALTER TABLE "ccse_attempts" ADD COLUMN "kind" text DEFAULT 'exam' NOT NULL;--> statement-breakpoint
ALTER TABLE "ccse_attempt_questions" ADD COLUMN "question_text" text;--> statement-breakpoint
ALTER TABLE "ccse_attempt_questions" ADD COLUMN "options" json;--> statement-breakpoint
ALTER TABLE "ccse_attempt_questions" ADD COLUMN "correct_option" integer;--> statement-breakpoint
ALTER TABLE "ccse_attempt_questions" ADD COLUMN "category" text;--> statement-breakpoint
ALTER TABLE "ccse_attempt_questions" ADD COLUMN "source" text;--> statement-breakpoint
-- Editada a mano (SPEC 22): los intentos existentes copian la pregunta del banco antes del NOT NULL.
UPDATE "ccse_attempt_questions" AS aq
SET "question_text" = q."question_text",
    "options" = q."options",
    "correct_option" = q."correct_option",
    "category" = q."category",
    "source" = q."source"
FROM "ccse_questions" AS q
WHERE q."id" = aq."question_id";--> statement-breakpoint
ALTER TABLE "ccse_attempt_questions" ALTER COLUMN "question_text" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "ccse_attempt_questions" ALTER COLUMN "options" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "ccse_attempt_questions" ALTER COLUMN "correct_option" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "ccse_attempt_questions" ALTER COLUMN "category" SET NOT NULL;
