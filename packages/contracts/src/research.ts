import { z } from "zod";

/**
 * Research and approval (spec stories 22-27 and 40): keyword candidates, the
 * weekly approval API and the backlog the writer consumes.
 *
 * There is no paid SEO data in the MVP: `volume` and `difficulty` stay `null`
 * (show them blank) and are never estimated. The AI-gap score comes from the
 * transparent heuristic in `apps/engine/src/research/score.ts`; its inputs and
 * components are stored in `scoreBreakdown` so the operator sees why a
 * candidate ranks where it does.
 */

/** new → approved (backlog) → used (taken by the writer); rejected is remembered and never proposed again. */
export const KEYWORD_STATUSES = ["new", "approved", "rejected", "used"] as const;
export const KeywordStatusSchema = z.enum(KEYWORD_STATUSES);
export type KeywordStatus = z.infer<typeof KeywordStatusSchema>;

export const KEYWORD_INTENTS = ["informational", "commercial", "transactional", "navigational"] as const;
export const KeywordIntentSchema = z.enum(KEYWORD_INTENTS);
export type KeywordIntent = z.infer<typeof KeywordIntentSchema>;

/** The post templates the writer supports. */
export const KEYWORD_TEMPLATES = ["answer", "compare", "howto", "glossary", "best", "stats"] as const;
export const KeywordTemplateSchema = z.enum(KEYWORD_TEMPLATES);
export type KeywordTemplate = z.infer<typeof KeywordTemplateSchema>;

export const SOURCE_KINDS = ["paa", "reddit", "forum", "competitor", "search", "other"] as const;
/** Where a question was found. Only http(s) URLs are kept. */
export const KeywordSourceSchema = z.object({
	url: z.url({ protocol: /^https?$/ }),
	title: z.string().max(300).nullable().default(null),
	/** paa = People Also Ask style, reddit, forum thread, competitor FAQ or page, search result. */
	kind: z.enum(SOURCE_KINDS).default("other"),
});
export type KeywordSource = z.infer<typeof KeywordSourceSchema>;

/** One search result looked at while scoring a question (the AI-gap inputs). */
export const GapResultSchema = z.object({
	url: z.string().max(2000),
	domain: z.string().max(253),
	/** Does the page answer the question directly and well (dedicated, specific, current)? Judged by the model from the search result. */
	strongAnswer: z.boolean(),
	/** A business that sells something like the site's product (not a publisher, forum or encyclopedia). */
	competitor: z.boolean(),
	/** The site's own domain. Set by the engine from the URL, never by the model. */
	own: z.boolean(),
	/** The page is about exactly this question, not a broader topic (ai-gap-v2). */
	exact: z.boolean().optional(),
	/** The page is people asking this question (a forum, Reddit or Q&A thread) (ai-gap-v2). */
	asking: z.boolean().optional(),
});
export type GapResult = z.infer<typeof GapResultSchema>;

/**
 * Whether the site's knowledge supports the proposed template (a stats post
 * needs figures, a compare or best post needs evidence about the compared
 * things). When it does not, research assigns `answer` and says why here.
 */
export const TemplateFitSchema = z.object({
	/** The template discovery proposed. */
	proposed: KeywordTemplateSchema,
	/** The template stored on the keyword. */
	assigned: KeywordTemplateSchema,
	reason: z.string().max(500),
	/** Knowledge chunks relevant to the question. */
	relevantChunks: z.int().optional(),
	/** stats: the distinct figures found in them. */
	figures: z.array(z.string()).optional(),
	/** compare: relevant chunks per compared side. */
	sides: z.array(z.object({ side: z.string(), chunks: z.int() })).optional(),
});
export type TemplateFit = z.infer<typeof TemplateFitSchema>;

/**
 * Why a candidate ranks where it does. `components` are 0-1 values, `weights`
 * the formula's weights, `inputs` the evidence the components were computed from.
 */
export const ScoreBreakdownSchema = z.object({
	/** Version of the formula; bump when the weights change. */
	formula: z.string(),
	/** Overall rank score (0-1). */
	rank: z.number().min(0).max(1),
	/** AI-gap score (0-1): how much of this question's answer space is open to us. */
	aiGap: z.number().min(0).max(1),
	components: z.object({
		/** 1 - strong answers / results. High when top results are weak answer pages (v1 input; kept for display). */
		weakAnswers: z.number().min(0).max(1),
		/** min(1, competitor results / 2). High when competitors are cited. */
		competitorPresence: z.number().min(0).max(1),
		/** 1 when the site has no page on the question, 0 when it does. */
		notCoveredByUs: z.number().min(0).max(1),
		/** min(1, distinct source domains / 3): real people asked this in more than one place. */
		demand: z.number().min(0).max(1),
		/** 0-1, how well the question fits the site's product and audience (model judgement). */
		fit: z.number().min(0).max(1),
		/** Story 40: added to the rank when competitors are cited and we are not. */
		competitorsWeAreNotBoost: z.number().min(0).max(1),
		/** ai-gap-v2: 1 / (1 + strong exact-answer pages). */
		answerOpenness: z.number().min(0).max(1).optional(),
		/** ai-gap-v2: fit and intent together (commercial intent ranks higher). */
		productFit: z.number().min(0).max(1).optional(),
		/** ai-gap-v2: how specific the question is (topic words). */
		specificity: z.number().min(0).max(1).optional(),
		/** ai-gap-v2: share of the question's topic words in the site's product facts. */
		factCoverage: z.number().min(0).max(1).optional(),
	}),
	weights: z.record(z.string(), z.number()),
	inputs: z.object({
		results: z.array(GapResultSchema).max(20),
		competitorCited: z.boolean(),
		siteHasPage: z.boolean(),
		/** What made siteHasPage true: "search result" (our domain ranked) and/or "post" (similar existing post title). */
		siteHasPageBecause: z.array(z.string()),
		sourceDomains: z.array(z.string()),
		/** ai-gap-v2: weighted count of distinct places people ask it, and those domains. */
		askers: z.number().optional(),
		askingDomains: z.array(z.string()).optional(),
		/** ai-gap-v2: strong pages answering exactly this question. */
		strongExactAnswers: z.int().optional(),
		intent: z.string().optional(),
		intentValue: z.number().optional(),
	}),
	/** The model's one-sentence reason, shown to the operator. */
	note: z.string().max(500).nullable().default(null),
	/** Whether the knowledge supports the proposed template, and the template assigned. */
	templateFit: TemplateFitSchema.optional(),
});
export type ScoreBreakdown = z.infer<typeof ScoreBreakdownSchema>;

export const KeywordSchema = z.object({
	id: z.uuid(),
	siteId: z.uuid(),
	/** The question or keyword (the DB column is `query`). */
	question: z.string(),
	intent: KeywordIntentSchema.nullable(),
	template: KeywordTemplateSchema.nullable(),
	/** Always null in the MVP (no paid SEO data); show blank. */
	volume: z.int().nullable(),
	/** Always null in the MVP; show blank. */
	difficulty: z.int().nullable(),
	/** 0-1; null only for keywords that were not found by research. */
	aiGap: z.number().min(0).max(1).nullable(),
	/** Overall rank score, 0-1. */
	score: z.number().min(0).max(1).nullable(),
	scoreBreakdown: ScoreBreakdownSchema.nullable(),
	sources: z.array(KeywordSourceSchema),
	status: KeywordStatusSchema,
	notes: z.string().nullable(),
	/** The research run that proposed it. */
	runId: z.uuid().nullable(),
	approvedAt: z.iso.datetime().nullable(),
	/** When the writer took it from the backlog. */
	takenAt: z.iso.datetime().nullable(),
	createdAt: z.iso.datetime(),
	updatedAt: z.iso.datetime(),
});
export type Keyword = z.infer<typeof KeywordSchema>;

// --- requests and responses (all under /api/sites/:id)

/** GET /keywords. Ranked: `new` by score; `approved` in backlog order (approval time, then score). */
export const KeywordListQuerySchema = z.object({
	status: KeywordStatusSchema.optional(),
	/** Only candidates from this research run (the latest batch). */
	runId: z.uuid().optional(),
	limit: z.coerce.number().int().min(1).max(200).default(50),
	offset: z.coerce.number().int().min(0).default(0),
});
export type KeywordListQuery = z.input<typeof KeywordListQuerySchema>;

export const KeywordCountsSchema = z.object({ new: z.int(), approved: z.int(), rejected: z.int(), used: z.int() });
export type KeywordCounts = z.infer<typeof KeywordCountsSchema>;

export const KeywordListResponseSchema = z.object({ keywords: z.array(KeywordSchema), counts: KeywordCountsSchema });
export type KeywordListResponse = z.infer<typeof KeywordListResponseSchema>;

/** One keyword: every action returns the updated item (one request, under five minutes for the week). */
export const KeywordResponseSchema = z.object({ keyword: KeywordSchema });
export type KeywordResponse = z.infer<typeof KeywordResponseSchema>;

/** PATCH /keywords/:keywordId. Send at least one field. */
export const KeywordEditRequestSchema = z
	.object({
		question: z.string().trim().min(5).max(300).optional(),
		template: KeywordTemplateSchema.optional(),
		notes: z.string().trim().max(2000).nullable().optional(),
	})
	.strict()
	.refine((v) => Object.keys(v).length > 0, "send at least one of question, template, notes");
export type KeywordEditRequest = z.input<typeof KeywordEditRequestSchema>;

/** POST /keywords/bulk. */
export const KeywordBulkRequestSchema = z.object({
	action: z.enum(["approve", "reject"]),
	ids: z.array(z.uuid()).min(1).max(100),
});
export type KeywordBulkRequest = z.input<typeof KeywordBulkRequestSchema>;

/** Items that could not be changed (not found, already used) are listed; the rest are changed. */
export const KeywordBulkResponseSchema = z.object({
	keywords: z.array(KeywordSchema),
	failed: z.array(z.object({ id: z.string(), code: z.string(), message: z.string() })),
});
export type KeywordBulkResponse = z.infer<typeof KeywordBulkResponseSchema>;

/** GET /backlog: approved keywords in the order the writer takes them. */
export const BacklogResponseSchema = z.object({ keywords: z.array(KeywordSchema) });
export type BacklogResponse = z.infer<typeof BacklogResponseSchema>;

/** What the `research` run stores as its output. */
export const ResearchRunOutputSchema = z.object({
	candidates: z.int(),
	/** Questions found by the model before filtering. */
	discovered: z.int(),
	droppedDuplicates: z.int(),
	droppedRejectedBefore: z.int(),
	droppedForbidden: z.int(),
	droppedUnfit: z.int(),
	keywordIds: z.array(z.uuid()),
	/** `sent`, `skipped: no slack-webhook secret` or `failed: <reason>`. */
	slack: z.string(),
});
export type ResearchRunOutput = z.infer<typeof ResearchRunOutputSchema>;
