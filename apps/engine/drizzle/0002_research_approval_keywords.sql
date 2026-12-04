ALTER TABLE "keywords" ALTER COLUMN "status" SET DEFAULT 'new';--> statement-breakpoint
ALTER TABLE "keywords" ADD COLUMN "score" double precision;--> statement-breakpoint
ALTER TABLE "keywords" ADD COLUMN "score_breakdown" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "keywords" ADD COLUMN "sources" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "keywords" ADD COLUMN "notes" text;--> statement-breakpoint
ALTER TABLE "keywords" ADD COLUMN "run_id" uuid;--> statement-breakpoint
ALTER TABLE "keywords" ADD COLUMN "approved_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "keywords" ADD COLUMN "taken_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "keywords" ADD COLUMN "taken_by" text;--> statement-breakpoint
ALTER TABLE "keywords" ADD CONSTRAINT "keywords_run_id_runs_id_fk" FOREIGN KEY ("run_id") REFERENCES "public"."runs"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "keywords_site_backlog_idx" ON "keywords" USING btree ("site_id","status","approved_at");--> statement-breakpoint
CREATE UNIQUE INDEX "keywords_site_taken_by_key" ON "keywords" USING btree ("site_id","taken_by");--> statement-breakpoint
UPDATE "keywords" SET "status" = 'new' WHERE "status" = 'candidate';
