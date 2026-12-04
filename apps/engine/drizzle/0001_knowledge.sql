-- Knowledge module (M1): pgvector embeddings on knowledge chunks, source metadata, and the per-site brand pack.
-- Hand-checked. bge-small-en-v1.5 gives 384 dimensions; a different embedder needs a new migration.
CREATE EXTENSION IF NOT EXISTS vector;--> statement-breakpoint
CREATE TABLE "brand_packs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"site_id" uuid NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"content" jsonb NOT NULL,
	"run_id" uuid,
	"approved_at" timestamp with time zone,
	"approved_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "kb_chunks" ADD COLUMN "meta" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "kb_chunks" ADD COLUMN "fetched_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "kb_chunks" ADD COLUMN "embedding" vector(384);--> statement-breakpoint
ALTER TABLE "kb_chunks" ADD COLUMN "embedding_model" text;--> statement-breakpoint
ALTER TABLE "brand_packs" ADD CONSTRAINT "brand_packs_site_id_sites_id_fk" FOREIGN KEY ("site_id") REFERENCES "public"."sites"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "brand_packs" ADD CONSTRAINT "brand_packs_run_id_runs_id_fk" FOREIGN KEY ("run_id") REFERENCES "public"."runs"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "brand_packs_site_key" ON "brand_packs" USING btree ("site_id");--> statement-breakpoint
CREATE INDEX "kb_chunks_site_ref_idx" ON "kb_chunks" USING btree ("site_id","source","source_ref");--> statement-breakpoint
CREATE INDEX "kb_chunks_embedding_idx" ON "kb_chunks" USING hnsw ("embedding" vector_cosine_ops);