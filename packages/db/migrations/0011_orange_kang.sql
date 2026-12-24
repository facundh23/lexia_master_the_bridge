ALTER TABLE "ccse_questions" ADD COLUMN "slug" text;--> statement-breakpoint
ALTER TABLE "ccse_questions" ADD COLUMN "exam_task" integer;--> statement-breakpoint
ALTER TABLE "ccse_questions" ADD COLUMN "valid_year" integer;--> statement-breakpoint
ALTER TABLE "ccse_questions" ADD CONSTRAINT "ccse_questions_slug_unique" UNIQUE("slug");