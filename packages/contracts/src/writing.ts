import { z } from "zod";
import { DRAFT_TEMPLATES, DraftSchema, LinkSchema, PostSchema, PostStateSchema } from "./posts.ts";

/**
 * Writing, checks and publishing: the brief, the five gates, the held queue,
 * posts, unpublish and the daily digest (spec stories 28-36, 52-56).
 */

export const GATES = ["facts", "rules", "original", "structure", "review"] as const;
export type GateName = (typeof GATES)[number];
export const GateNameSchema = z.enum(GATES);

/**
 * Gate thresholds. Defaults are the spec's proposed values; each site can tune
 * them in its profile (`profile.gates`).
 */
export const GateThresholdsSchema = z.object({
	/** facts: also ask a model whether each claim follows from its chunks. */
	factsEntailment: z.boolean().default(true),
	/** facts: a draft needs at least this many claims (0 lets a claim-free draft through). */
	minClaims: z.int().min(0).max(50).default(1),
	/** rules: also ask a model to look for forbidden claims/topics the plain match misses. */
	rulesModelCheck: z.boolean().default(true),
	/**
	 * original: an existing post at or above this similarity (embedding cosine
	 * of the post text) may be a duplicate. Posts in one niche sit high (bge
	 * neighbours reach 0.95 on BeMe), so above this a model decides whether the
	 * draft answers the same question (`originalIntentCheck`). Calibration:
	 * docs/originality.md.
	 */
	originalMaxSimilarity: z.number().min(0).max(1).default(0.88),
	/** original: at or above this similarity the draft is a near copy and fails without a model call. */
	originalNearCopy: z.number().min(0).max(1).default(0.97),
	/**
	 * original: ask a model whether a draft between `originalMaxSimilarity` and
	 * `originalNearCopy` answers the same question or search intent as the
	 * existing post; only a duplicate fails. Off: every post at or above
	 * `originalMaxSimilarity` fails.
	 */
	originalIntentCheck: z.boolean().default(true),
	answerMinWords: z.int().min(1).max(500).default(40),
	answerMaxWords: z.int().min(1).max(500).default(60),
	/** structure: links to the client domain (posts or site pages). */
	minInternalLinks: z.int().min(0).max(50).default(3),
	/** review: rubric score out of 10 from a separate model call (agent `reviewer`). */
	reviewMinScore: z.number().min(0).max(10).default(8),
	/**
	 * review: when review is the only failing gate and the score is at least
	 * this, check-and-publish revises the draft once from the reviewer's notes
	 * and re-runs all five gates. null turns the self-revision off.
	 */
	reviseMinScore: z.number().min(0).max(10).nullable().default(6),
});
export type GateThresholds = z.infer<typeof GateThresholdsSchema>;

/** One machine-readable reason a gate gives. `code` is stable; `message` is for people. */
export const GateReasonSchema = z.object({
	code: z.string(),
	message: z.string(),
	detail: z.record(z.string(), z.unknown()).optional(),
});
export type GateReason = z.infer<typeof GateReasonSchema>;

export const GateResultSchema = z.object({
	gate: GateNameSchema,
	pass: z.boolean(),
	reasons: z.array(GateReasonSchema),
});
export type GateResult = z.infer<typeof GateResultSchema>;

/** A stored gate result (one row of `checks`). */
export const CheckRecordSchema = GateResultSchema.extend({
	id: z.uuid(),
	runId: z.uuid().nullable(),
	createdAt: z.iso.datetime(),
});
export type CheckRecord = z.infer<typeof CheckRecordSchema>;

/** The plan for one post. */
export const BriefSchema = z.object({
	keywordId: z.uuid().nullable(),
	query: z.string(),
	template: z.enum(DRAFT_TEMPLATES),
	workingTitle: z.string(),
	outline: z.array(z.object({ heading: z.string(), points: z.array(z.string()) })),
	/** Internal link targets on the client domain (existing posts and site pages). */
	targetLinks: z.array(LinkSchema),
	/** Knowledge chunks the writer may cite. */
	evidenceChunkIds: z.array(z.string()),
});
export type Brief = z.infer<typeof BriefSchema>;

// --- posts API

export const PostListQuerySchema = z.object({
	/** One state or a comma-separated list, e.g. `held` or `published,refreshed`. */
	state: z
		.string()
		.optional()
		.transform((s) => (s ? s.split(",").map((x) => x.trim()).filter(Boolean) : undefined))
		.pipe(z.array(PostStateSchema).optional()),
	limit: z.coerce.number().int().min(1).max(200).default(50),
});

export const PostSummarySchema = PostSchema.extend({
	/** Gates that failed on the latest check of each gate (empty unless held). */
	failingGates: z.array(GateNameSchema),
	/** The draft's template (or the brief's, before a draft exists). */
	template: z.enum(DRAFT_TEMPLATES).nullable().default(null),
	/** Failing gates with their reasons, so the held queue can say why without opening each post (empty unless held). */
	failing: z.array(GateResultSchema).default([]),
});
export type PostSummary = z.infer<typeof PostSummarySchema>;

export const PostListResponseSchema = z.object({ posts: z.array(PostSummarySchema) });
export type PostListResponse = z.infer<typeof PostListResponseSchema>;

export const PostDetailSchema = z.object({
	post: PostSchema,
	brief: BriefSchema.nullable(),
	draft: DraftSchema.nullable(),
	/** Latest result per gate. */
	checks: z.array(CheckRecordSchema),
	/** Failing gates with their reasons, from `checks`. */
	failing: z.array(GateResultSchema),
});
export type PostDetail = z.infer<typeof PostDetailSchema>;
export const PostDetailResponseSchema = PostDetailSchema;
export type PostDetailResponse = PostDetail;

/** Edit a held post's draft. The draft is validated against DraftSchema. */
export const HeldEditRequestSchema = z.object({ draft: DraftSchema });
export type HeldEditRequest = z.input<typeof HeldEditRequestSchema>;

/** Release and unpublish run as jobs (a transition needs a run id); the response carries the run. */
export const PostActionRequestSchema = z.object({
	idempotencyKey: z.string().regex(/^[A-Za-z0-9_.-]{1,120}$/).optional(),
});

// --- digest

export const DigestSchema = z.object({
	siteId: z.uuid(),
	/** Local calendar day in the site's time zone, `YYYY-MM-DD`. */
	day: z.string(),
	timeZone: z.string(),
	published: z.array(z.object({ postId: z.uuid(), title: z.string().nullable(), url: z.string().nullable() })),
	held: z.array(z.object({ postId: z.uuid(), title: z.string().nullable(), failingGates: z.array(GateNameSchema) })),
	unpublished: z.array(z.object({ postId: z.uuid(), title: z.string().nullable() })),
	costUsd: z.number(),
	monthToDateUsd: z.number(),
	monthlyBudgetUsd: z.number(),
	paused: z.boolean(),
});
export type Digest = z.infer<typeof DigestSchema>;
export const DigestQuerySchema = z.object({ day: z.iso.date().optional() });
export const DigestResponseSchema = z.object({ digest: DigestSchema });
export type DigestResponse = z.infer<typeof DigestResponseSchema>;
