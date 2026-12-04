/**
 * Database tables (spec "Data model"). Every site-owned table has a `site_id`
 * foreign key. This module is private to `src/db/`: other modules reach the
 * data only through `Database.forSite(siteId)` (see `scoped.ts`), so no query
 * on a site-owned table can run without a site scope. `test/isolation.test.ts`
 * fails if anything outside `src/db/` imports this file.
 */
import { sql } from "drizzle-orm";
import {
	bigint,
	boolean,
	date,
	doublePrecision,
	index,
	integer,
	jsonb,
	pgTable,
	text,
	timestamp,
	uniqueIndex,
	uuid,
	vector,
} from "drizzle-orm/pg-core";

const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();
const updatedAt = () => timestamp("updated_at", { withTimezone: true }).notNull().defaultNow();
const siteId = () =>
	uuid("site_id")
		.notNull()
		.references(() => sites.id, { onDelete: "cascade" });

export const sites = pgTable(
	"sites",
	{
		id: uuid("id").primaryKey().defaultRandom(),
		slug: text("slug").notNull(),
		domain: text("domain").notNull(),
		/** The full site profile (contracts SiteProfileSchema). */
		profile: jsonb("profile").notNull(),
		createdAt: createdAt(),
		updatedAt: updatedAt(),
	},
	(t) => [uniqueIndex("sites_slug_key").on(t.slug), uniqueIndex("sites_domain_key").on(t.domain)],
);

export const operators = pgTable(
	"operators",
	{
		id: uuid("id").primaryKey().defaultRandom(),
		email: text("email").notNull(),
		/** TOTP secret, sealed with the secrets envelope. */
		totpSecret: text("totp_secret").notNull(),
		/** Last accepted TOTP time step; a code is never accepted twice. */
		lastTotpStep: bigint("last_totp_step", { mode: "number" }),
		disabled: boolean("disabled").notNull().default(false),
		lastLoginAt: timestamp("last_login_at", { withTimezone: true }),
		createdAt: createdAt(),
	},
	(t) => [uniqueIndex("operators_email_key").on(t.email)],
);

export const sessions = pgTable(
	"sessions",
	{
		/** SHA-256 of the session token; the token itself is only in the cookie. */
		tokenHash: text("token_hash").primaryKey(),
		operatorId: uuid("operator_id")
			.notNull()
			.references(() => operators.id, { onDelete: "cascade" }),
		createdAt: createdAt(),
		expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
		userAgent: text("user_agent"),
	},
	(t) => [index("sessions_operator_idx").on(t.operatorId)],
);

export const kbChunks = pgTable(
	"kb_chunks",
	{
		id: uuid("id").primaryKey().defaultRandom(),
		siteId: siteId(),
		/** human | code | crawl | agent (trust order human > code > crawl > agent). */
		source: text("source").notNull(),
		text: text("text").notNull(),
		sourceRef: text("source_ref"),
		/** Agent learnings are never evidence for claims. */
		evidential: boolean("evidential").notNull().default(true),
		/** Source details (page title and heading, fact kind and files, note title). */
		meta: jsonb("meta").notNull().default({}),
		/** When the source was read (crawl fetch, code read). */
		fetchedAt: timestamp("fetched_at", { withTimezone: true }),
		/** Embedding from the knowledge Embedder (dimensions fixed by the model; see src/knowledge/embedder.ts). */
		embedding: vector("embedding", { dimensions: 384 }),
		/** Embedder id that produced `embedding`; chunks from another model are re-embedded. */
		embeddingModel: text("embedding_model"),
		createdAt: createdAt(),
		updatedAt: updatedAt(),
	},
	(t) => [
		index("kb_chunks_site_idx").on(t.siteId, t.source),
		index("kb_chunks_site_ref_idx").on(t.siteId, t.source, t.sourceRef),
		index("kb_chunks_embedding_idx").using("hnsw", t.embedding.op("vector_cosine_ops")),
	],
);

/** One brand pack per site: drafted by the `brand-pack` job, edited and approved by an operator. */
export const brandPacks = pgTable(
	"brand_packs",
	{
		id: uuid("id").primaryKey().defaultRandom(),
		siteId: siteId(),
		/** draft | approved */
		status: text("status").notNull().default("draft"),
		/** contracts BrandPackContentSchema */
		content: jsonb("content").notNull(),
		runId: uuid("run_id").references(() => runs.id, { onDelete: "set null" }),
		approvedAt: timestamp("approved_at", { withTimezone: true }),
		approvedBy: text("approved_by"),
		createdAt: createdAt(),
		updatedAt: updatedAt(),
	},
	(t) => [uniqueIndex("brand_packs_site_key").on(t.siteId)],
);

export const keywords = pgTable(
	"keywords",
	{
		id: uuid("id").primaryKey().defaultRandom(),
		siteId: siteId(),
		query: text("query").notNull(),
		intent: text("intent"),
		volume: integer("volume"),
		difficulty: integer("difficulty"),
		aiGap: doublePrecision("ai_gap"),
		template: text("template"),
		/** new | approved | rejected | used (taken by the writer) */
		status: text("status").notNull().default("new"),
		metrics: jsonb("metrics").notNull().default({}),
		/** Overall rank score 0-1 (research). */
		score: doublePrecision("score"),
		/** Why the candidate ranks where it does: formula, inputs and components (contracts ScoreBreakdownSchema). */
		scoreBreakdown: jsonb("score_breakdown").notNull().default({}),
		/** Where the question was found (contracts KeywordSourceSchema[]). */
		sources: jsonb("sources").notNull().default([]),
		notes: text("notes"),
		/** The research run that proposed it. */
		runId: uuid("run_id").references(() => runs.id, { onDelete: "set null" }),
		approvedAt: timestamp("approved_at", { withTimezone: true }),
		/** When the writer took it from the backlog, and the idempotency key it took it with. */
		takenAt: timestamp("taken_at", { withTimezone: true }),
		takenBy: text("taken_by"),
		createdAt: createdAt(),
		updatedAt: updatedAt(),
	},
	(t) => [
		uniqueIndex("keywords_site_query_key").on(t.siteId, sql`lower(${t.query})`),
		index("keywords_site_status_idx").on(t.siteId, t.status),
		index("keywords_site_backlog_idx").on(t.siteId, t.status, t.approvedAt),
		uniqueIndex("keywords_site_taken_by_key").on(t.siteId, t.takenBy),
	],
);

export const posts = pgTable(
	"posts",
	{
		id: uuid("id").primaryKey().defaultRandom(),
		siteId: siteId(),
		keywordId: uuid("keyword_id").references(() => keywords.id, { onDelete: "set null" }),
		state: text("state").notNull().default("candidate"),
		slug: text("slug"),
		title: text("title"),
		/** Brief and draft (structured blocks, never HTML). */
		content: jsonb("content").notNull().default({}),
		storeId: text("store_id"),
		url: text("url"),
		publishedAt: timestamp("published_at", { withTimezone: true }),
		createdAt: createdAt(),
		updatedAt: updatedAt(),
	},
	(t) => [index("posts_site_state_idx").on(t.siteId, t.state), uniqueIndex("posts_site_slug_key").on(t.siteId, t.slug)],
);

export const runs = pgTable(
	"runs",
	{
		id: uuid("id").primaryKey().defaultRandom(),
		siteId: siteId(),
		job: text("job").notNull(),
		/** queued | running | succeeded | failed | refused */
		status: text("status").notNull(),
		trigger: text("trigger").notNull(),
		idempotencyKey: text("idempotency_key").notNull(),
		input: jsonb("input").notNull().default({}),
		output: jsonb("output"),
		error: text("error"),
		errorCode: text("error_code"),
		retryable: boolean("retryable").notNull().default(false),
		attempts: integer("attempts").notNull().default(0),
		inputTokens: integer("input_tokens").notNull().default(0),
		outputTokens: integer("output_tokens").notNull().default(0),
		cacheReadTokens: integer("cache_read_tokens").notNull().default(0),
		cacheWriteTokens: integer("cache_write_tokens").notNull().default(0),
		webSearches: integer("web_searches").notNull().default(0),
		/** Cost in micro-dollars (1 USD = 1,000,000) to keep sums exact. */
		costMicros: bigint("cost_micros", { mode: "number" }).notNull().default(0),
		createdAt: createdAt(),
		startedAt: timestamp("started_at", { withTimezone: true }),
		finishedAt: timestamp("finished_at", { withTimezone: true }),
	},
	(t) => [
		uniqueIndex("runs_site_job_key").on(t.siteId, t.job, t.idempotencyKey),
		index("runs_site_created_idx").on(t.siteId, t.createdAt),
	],
);

export const checks = pgTable(
	"checks",
	{
		id: uuid("id").primaryKey().defaultRandom(),
		siteId: siteId(),
		postId: uuid("post_id")
			.notNull()
			.references(() => posts.id, { onDelete: "cascade" }),
		/** facts | rules | original | structure | review */
		gate: text("gate").notNull(),
		pass: boolean("pass").notNull(),
		reasons: jsonb("reasons").notNull().default([]),
		runId: uuid("run_id").references(() => runs.id, { onDelete: "set null" }),
		createdAt: createdAt(),
	},
	(t) => [index("checks_site_post_idx").on(t.siteId, t.postId)],
);

export const metrics = pgTable(
	"metrics",
	{
		id: uuid("id").primaryKey().defaultRandom(),
		siteId: siteId(),
		postId: uuid("post_id")
			.notNull()
			.references(() => posts.id, { onDelete: "cascade" }),
		day: date("day").notNull(),
		impressions: integer("impressions").notNull().default(0),
		clicks: integer("clicks").notNull().default(0),
		position: doublePrecision("position"),
		ctr: doublePrecision("ctr"),
		createdAt: createdAt(),
	},
	(t) => [uniqueIndex("metrics_post_day_key").on(t.siteId, t.postId, t.day)],
);

export const citations = pgTable(
	"citations",
	{
		id: uuid("id").primaryKey().defaultRandom(),
		siteId: siteId(),
		engine: text("engine").notNull(),
		prompt: text("prompt").notNull(),
		mentioned: boolean("mentioned").notNull(),
		citedUrl: text("cited_url"),
		runId: uuid("run_id").references(() => runs.id, { onDelete: "set null" }),
		observedAt: timestamp("observed_at", { withTimezone: true }).notNull(),
		createdAt: createdAt(),
	},
	(t) => [index("citations_site_observed_idx").on(t.siteId, t.observedAt)],
);

export const secrets = pgTable(
	"secrets",
	{
		id: uuid("id").primaryKey().defaultRandom(),
		siteId: siteId(),
		kind: text("kind").notNull(),
		/** Sealed envelope (JSON); see src/secrets/envelope.ts. */
		ciphertext: text("ciphertext").notNull(),
		keyVersion: integer("key_version").notNull(),
		createdAt: createdAt(),
		updatedAt: updatedAt(),
	},
	(t) => [uniqueIndex("secrets_site_kind_key").on(t.siteId, t.kind)],
);

export const auditLog = pgTable(
	"audit_log",
	{
		id: uuid("id").primaryKey().defaultRandom(),
		siteId: siteId(),
		action: text("action").notNull(),
		/** `operator:<email>` or `job:<name>` or `system`. */
		actor: text("actor").notNull(),
		runId: uuid("run_id").references(() => runs.id, { onDelete: "set null" }),
		subjectType: text("subject_type"),
		subjectId: text("subject_id"),
		detail: jsonb("detail").notNull().default({}),
		createdAt: createdAt(),
	},
	(t) => [index("audit_log_site_created_idx").on(t.siteId, t.createdAt)],
);

/** Operator alerts (budget reached, ...). Shown on the spend screen and in the digest. */
export const alerts = pgTable(
	"alerts",
	{
		id: uuid("id").primaryKey().defaultRandom(),
		siteId: siteId(),
		kind: text("kind").notNull(),
		message: text("message").notNull(),
		runId: uuid("run_id").references(() => runs.id, { onDelete: "set null" }),
		acknowledgedAt: timestamp("acknowledged_at", { withTimezone: true }),
		createdAt: createdAt(),
	},
	(t) => [index("alerts_site_created_idx").on(t.siteId, t.createdAt)],
);
