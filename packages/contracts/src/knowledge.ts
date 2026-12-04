import { z } from "zod";
import { RunSchema } from "./jobs.ts";
import { SiteSchema } from "./site-profile.ts";

/**
 * Knowledge API shapes (spec stories 1–7 and 18–21): knowledge chunks, operator
 * notes, the brand pack, repository connection and knowledge status.
 */

/** Trust order: human > code > crawl > agent. Agent learnings are never evidence. */
export const KNOWLEDGE_SOURCES = ["human", "code", "crawl", "agent"] as const;
export type KnowledgeSource = (typeof KNOWLEDGE_SOURCES)[number];
export const KnowledgeSourceSchema = z.enum(KNOWLEDGE_SOURCES);

export const KnowledgeChunkSchema = z.object({
	id: z.uuid(),
	siteId: z.uuid(),
	source: KnowledgeSourceSchema,
	text: z.string(),
	/** Page URL (crawl), file paths (code), `note` or `brand-pack` (human). */
	sourceRef: z.string().nullable(),
	/** False for agent learnings: never used as evidence for claims. */
	evidential: z.boolean(),
	/** Source details: page title and heading (crawl), fact kind and files (code), note title (human). */
	meta: z.record(z.string(), z.unknown()),
	/** When the source was read (crawl fetch, code read); null for notes. */
	fetchedAt: z.iso.datetime().nullable(),
	/** True once the chunk has an embedding and can be retrieved. */
	embedded: z.boolean(),
	createdAt: z.iso.datetime(),
	updatedAt: z.iso.datetime(),
});
export type KnowledgeChunk = z.infer<typeof KnowledgeChunkSchema>;

export const ChunkListQuerySchema = z.object({
	source: KnowledgeSourceSchema.optional(),
	/** Case-insensitive text search over chunk text and source reference. */
	q: z.string().trim().min(1).max(200).optional(),
	limit: z.coerce.number().int().min(1).max(200).default(50),
	offset: z.coerce.number().int().min(0).max(100_000).default(0),
});
export type ChunkListQuery = z.input<typeof ChunkListQuerySchema>;
export const ChunkListResponseSchema = z.object({ chunks: z.array(KnowledgeChunkSchema), total: z.int() });
export type ChunkListResponse = z.infer<typeof ChunkListResponseSchema>;
export const ChunkResponseSchema = z.object({ chunk: KnowledgeChunkSchema });
export type ChunkResponse = z.infer<typeof ChunkResponseSchema>;

/** An operator fact or note (source `human`, highest trust). */
export const NoteCreateRequestSchema = z.object({
	text: z.string().trim().min(1).max(4000),
	title: z.string().trim().min(1).max(200).optional(),
});
export type NoteCreateRequest = z.infer<typeof NoteCreateRequestSchema>;
export const NoteUpdateRequestSchema = NoteCreateRequestSchema.partial().refine((v) => v.text !== undefined || v.title !== undefined, "send text or title");
export type NoteUpdateRequest = z.infer<typeof NoteUpdateRequestSchema>;

// --- brand pack

export const BrandPackClaimSchema = z.object({
	claim: z.string().trim().min(1).max(500),
	/** Where the claim comes from (page URLs, file paths, `note`). */
	sources: z.array(z.string().max(500)).max(20).default([]),
});
export const BrandPackCompetitorSchema = z.object({
	name: z.string().trim().min(1).max(120),
	note: z.string().max(500).default(""),
});

export const BrandPackContentSchema = z.object({
	positioning: z.string().trim().max(2000).default(""),
	audience: z.array(z.string().trim().min(1).max(300)).max(20).default([]),
	competitors: z.array(BrandPackCompetitorSchema).max(20).default([]),
	voice: z
		.object({
			tone: z.array(z.string().trim().min(1).max(120)).max(12).default([]),
			do: z.array(z.string().trim().min(1).max(300)).max(20).default([]),
			dont: z.array(z.string().trim().min(1).max(300)).max(20).default([]),
		})
		.prefault({}),
	approvedClaims: z.array(BrandPackClaimSchema).max(60).default([]),
	suggestedForbiddenClaims: z.array(z.string().trim().min(1).max(500)).max(40).default([]),
	suggestedForbiddenTopics: z.array(z.string().trim().min(1).max(200)).max(40).default([]),
});
export type BrandPackContent = z.infer<typeof BrandPackContentSchema>;

export const BRAND_PACK_STATUSES = ["draft", "approved"] as const;
export const BrandPackSchema = z.object({
	siteId: z.uuid(),
	status: z.enum(BRAND_PACK_STATUSES),
	content: BrandPackContentSchema,
	/** The `brand-pack` run that drafted it; null after a hand edit only. */
	runId: z.uuid().nullable(),
	approvedAt: z.iso.datetime().nullable(),
	approvedBy: z.string().nullable(),
	createdAt: z.iso.datetime(),
	updatedAt: z.iso.datetime(),
});
export type BrandPack = z.infer<typeof BrandPackSchema>;
export const BrandPackResponseSchema = z.object({ brandPack: BrandPackSchema.nullable() });
export type BrandPackResponse = z.infer<typeof BrandPackResponseSchema>;
/** Replace the brand pack content. An approved pack goes back to draft until approved again. */
export const BrandPackPutRequestSchema = z.object({ content: BrandPackContentSchema });
export type BrandPackPutRequest = z.input<typeof BrandPackPutRequestSchema>;
export const BrandPackApproveResponseSchema = z.object({
	brandPack: BrandPackSchema,
	/** Human chunks written from the pack (they replace the previous pack's chunks). */
	chunksWritten: z.int(),
	/**
	 * Suggested forbidden claims and topics that are not yet in the site
	 * profile. They are offered, not applied: send them with PATCH /api/sites/:id.
	 */
	offered: z.object({ forbiddenClaims: z.array(z.string()), forbiddenTopics: z.array(z.string()) }),
});
export type BrandPackApproveResponse = z.infer<typeof BrandPackApproveResponseSchema>;

// --- repository

/**
 * Connect the site's repository (read-only). For GitHub, first store a
 * read-only token with PUT /api/sites/:id/secrets/github-token (and, for push
 * webhooks, a shared secret with PUT /api/sites/:id/secrets/github-webhook).
 * `local` is a checkout path on the worker, for development only.
 */
export const RepoConnectRequestSchema = z.discriminatedUnion("provider", [
	z.object({ provider: z.literal("github"), url: z.url().regex(/^https:\/\/github\.com\/[\w.-]+\/[\w.-]+?(?:\.git)?\/?$/, "must be https://github.com/<owner>/<repo>") }),
	z.object({ provider: z.literal("local"), path: z.string().trim().min(1).max(1000).regex(/^\//, "must be an absolute path") }),
	z.object({ provider: z.literal("none") }),
]);
export type RepoConnectRequest = z.infer<typeof RepoConnectRequestSchema>;
export const RepoConnectResponseSchema = z.object({ site: SiteSchema });

// --- status

export const SETUP_BLOCKERS = ["repo_not_connected", "code_read_pending"] as const;
export type SetupBlocker = (typeof SETUP_BLOCKERS)[number];

export const KnowledgeStatusResponseSchema = z.object({
	counts: z.object({ human: z.int(), code: z.int(), crawl: z.int(), agent: z.int() }),
	/** Chunks waiting for an embedding (not retrievable yet). */
	pendingEmbeddings: z.int(),
	lastCrawl: RunSchema.nullable(),
	lastCodeRead: RunSchema.nullable(),
	lastBrandPack: RunSchema.nullable(),
	brandPack: z.enum(BRAND_PACK_STATUSES).nullable(),
	repo: z.object({ provider: z.enum(["github", "local", "none"]), url: z.string().nullable(), path: z.string().nullable(), connected: z.boolean() }),
	/** What still blocks resuming the site (story 6). Empty when it may be resumed. */
	setupBlockers: z.array(z.enum(SETUP_BLOCKERS)),
});
export type KnowledgeStatusResponse = z.infer<typeof KnowledgeStatusResponseSchema>;

// --- onboarding

/** Queue the first crawl, then code-read (when a repo is connected), then the brand pack draft. */
export const OnboardResponseSchema = z.object({ run: RunSchema.nullable(), queued: z.array(z.string()) });
export type OnboardResponse = z.infer<typeof OnboardResponseSchema>;

// --- job inputs (run-now bodies)

export const FOLLOW_UP_JOBS = ["code-read", "brand-pack"] as const;
export const CrawlInputSchema = z.object({
	/** Start URL; defaults to https://<site domain>/. Links are followed on the same origin only. */
	startUrl: z.url().regex(/^https?:\/\//).optional(),
	/** Lower the profile's crawlMaxPages for this run. */
	maxPages: z.int().min(1).max(500).optional(),
	/** Pause between requests to the site, in ms (raised to the site's robots.txt Crawl-delay). */
	delayMs: z.int().min(0).max(10_000).default(1000),
	/** Jobs to queue after this one succeeds, in order. */
	followWith: z.array(z.enum(FOLLOW_UP_JOBS)).max(2).default([]),
});
export type CrawlInput = z.input<typeof CrawlInputSchema>;
export const CodeReadInputSchema = z.object({
	/** Commit that triggered the read (from the push webhook); informational. */
	commit: z.string().max(80).optional(),
	followWith: z.array(z.enum(FOLLOW_UP_JOBS)).max(2).default([]),
});
export const BrandPackInputSchema = z.object({ followWith: z.array(z.enum(FOLLOW_UP_JOBS)).max(2).default([]) });
