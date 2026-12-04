import { z } from "zod";

/**
 * Post state machine (spec "Key interfaces"). The engine enforces it in one
 * place (the posts repository); this table is the single definition.
 */
export const POST_STATES = [
	"candidate",
	"approved",
	"briefed",
	"drafted",
	"checked",
	"held",
	"dropped",
	"published",
	"refreshed",
	"merged",
	"noindex",
	"unpublished",
] as const;
export type PostState = (typeof POST_STATES)[number];
export const PostStateSchema = z.enum(POST_STATES);

export const POST_TRANSITIONS: Readonly<Record<PostState, readonly PostState[]>> = {
	candidate: ["approved"],
	approved: ["briefed"],
	briefed: ["drafted"],
	drafted: ["checked", "held"],
	checked: ["published", "held"],
	held: ["published", "dropped"],
	dropped: [],
	published: ["refreshed", "merged", "noindex", "unpublished"],
	// A refreshed post is live again; it can be refreshed, merged, hidden or removed later.
	refreshed: ["refreshed", "merged", "noindex", "unpublished"],
	merged: [],
	noindex: [],
	unpublished: [],
};

/** Transitions that change what readers see; each writes an audit row with its run id. */
export const AUDITED_TRANSITIONS: readonly PostState[] = ["published", "unpublished", "merged", "noindex"];

export function canTransition(from: PostState, to: PostState): boolean {
	return POST_TRANSITIONS[from].includes(to);
}

export const DRAFT_TEMPLATES = ["answer", "compare", "howto", "glossary", "best", "stats"] as const;
export type DraftTemplate = (typeof DRAFT_TEMPLATES)[number];

/**
 * Structured blocks; the writer never emits HTML. The first five are generic
 * text blocks; the rest match the reader theme's custom Portable Text blocks
 * (apps/site/CONTENT_MODEL.md), so each template carries its own structure:
 * howto → steps, compare → comparison, glossary → definition,
 * best → rankedList, stats → stat (always with a source). Limits mirror the
 * theme's, so a valid draft never renders half-broken.
 */
const plain = (max: number) => z.string().trim().min(1).max(max);
/** A link target inside a post: a client-domain path or an http(s) URL. */
const blockHref = z.string().max(500).regex(/^(?:\/(?!\/)|https?:\/\/)/, "a root-relative path or an http(s) URL");
/** Id of one of the site profile's calls to action. */
export const CtaIdSchema = z.string().regex(/^[a-z0-9][a-z0-9-]{0,39}$/, "a lowercase slug such as signup");

export const SourceSchema = z.object({
	title: plain(160),
	url: z.string().max(500).regex(/^https?:\/\//, "an http(s) URL"),
	publisher: plain(120).optional(),
});
export type Source = z.infer<typeof SourceSchema>;

export const BLOCK_TYPES = [
	"paragraph",
	"heading",
	"list",
	"quote",
	"table",
	"dataTable",
	"callout",
	"steps",
	"comparison",
	"definition",
	"rankedList",
	"stat",
	"cta",
] as const;
export type BlockType = (typeof BLOCK_TYPES)[number];

export const BlockSchema = z.discriminatedUnion("type", [
	z.object({ type: z.literal("paragraph"), text: z.string().min(1) }),
	z.object({ type: z.literal("heading"), level: z.union([z.literal(2), z.literal(3)]), text: z.string().min(1) }),
	z.object({ type: z.literal("list"), ordered: z.boolean(), items: z.array(z.string().min(1)).min(1) }),
	z.object({ type: z.literal("quote"), text: z.string().min(1), cite: z.string().optional() }),
	/** Places `tables[tableIndex]` here (rendered as a dataTable). */
	z.object({ type: z.literal("table"), tableIndex: z.int().min(0) }),
	z.object({
		type: z.literal("dataTable"),
		caption: plain(200).optional(),
		columns: z.array(plain(80)).min(1).max(8),
		rows: z.array(z.array(z.string().max(300))).min(1).max(50),
		/** The first cell of each row is a row header. */
		rowHeaders: z.boolean().optional(),
	}),
	/** Key takeaways (`tone: "takeaway"`), a note or a warning. Needs text or points. */
	z.object({
		type: z.literal("callout"),
		tone: z.enum(["takeaway", "note", "warning"]).default("note"),
		title: plain(120).optional(),
		text: plain(600).optional(),
		points: z.array(plain(300)).min(1).max(8).optional(),
	}),
	/** The how-to steps (howto). */
	z.object({
		type: z.literal("steps"),
		title: plain(120).optional(),
		/** ISO 8601 duration for the whole task, e.g. PT10M. */
		totalTime: z.string().regex(/^P(?:\d+D)?(?:T(?:\d+H)?(?:\d+M)?(?:\d+S)?)?$/).optional(),
		items: z.array(z.object({ name: plain(120), text: plain(800) })).min(2).max(20),
	}),
	/** The comparison table (compare): one value per compared item in each row. */
	z.object({
		type: z.literal("comparison"),
		caption: plain(200).optional(),
		items: z.array(plain(60)).min(2).max(4),
		rows: z.array(z.object({ feature: plain(120), values: z.array(z.string().max(200)) })).min(1).max(30),
		verdict: plain(600).optional(),
	}),
	/** The defined term (glossary). */
	z.object({
		type: z.literal("definition"),
		term: plain(80),
		text: plain(600),
		aliases: z.array(plain(80)).max(6).optional(),
	}),
	/** Ranked picks (best); the order is the rank. */
	z.object({
		type: z.literal("rankedList"),
		title: plain(120).optional(),
		items: z
			.array(z.object({ name: plain(120), text: plain(1000), bestFor: plain(120).optional(), url: blockHref.optional() }))
			.min(2)
			.max(20),
	}),
	/** One figure with its source (stats). No figure without a source. */
	z.object({
		type: z.literal("stat"),
		value: plain(40),
		label: plain(160),
		source: SourceSchema.pick({ title: true, url: true }),
		asOf: z.iso.date().optional(),
	}),
	/** An inline call to action: the id of one of the site profile's CTAs. */
	z.object({ type: z.literal("cta"), ctaId: CtaIdSchema }),
]);
export type Block = z.infer<typeof BlockSchema>;

/**
 * The structural block each template must contain (structure gate), as in
 * apps/site/CONTENT_MODEL.md "Templates". `answer` has none required.
 */
export const TEMPLATE_BLOCK: Readonly<Record<DraftTemplate, BlockType | null>> = {
	answer: null,
	compare: "comparison",
	howto: "steps",
	glossary: "definition",
	best: "rankedList",
	stats: "stat",
};

/** Optional JSON-LD types the reader theme can emit (beyond the always-on BlogPosting graph). */
export const READER_JSON_LD_TYPES = ["FAQPage", "HowTo", "DefinedTerm", "ItemList"] as const;

export const LinkSchema = z.object({ href: z.string().min(1), anchor: z.string().min(1) });

export const DraftSchema = z.object({
	template: z.enum(DRAFT_TEMPLATES),
	slug: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
	title: z.string().min(1).max(120),
	/** Canonical URL is not here: it comes from the site profile. */
	/** `title` overrides the page <title> (SEO panel); default `{title} | {site name}`. */
	meta: z.object({ title: z.string().min(1).max(200).optional(), description: z.string().min(1).max(320) }),
	/** The direct 40 to 60 word answer shown first. */
	answer: z.string().min(1),
	sections: z.array(z.object({ heading: z.string().min(1), blocks: z.array(BlockSchema) })),
	faq: z.array(z.object({ question: z.string().min(1), answer: z.string().min(1) })).default([]),
	tables: z
		.array(z.object({ caption: z.string(), columns: z.array(z.string()), rows: z.array(z.array(z.string())) }))
		.default([]),
	links: z.object({ internal: z.array(LinkSchema).default([]), outbound: z.array(LinkSchema).default([]) }).prefault({}),
	/** Every factual claim with the knowledge chunk ids that support it. */
	claims: z.array(z.object({ text: z.string().min(1), chunkIds: z.array(z.string()) })).default([]),
	jsonLdTypes: z.array(z.string()).default([]),
	/** Public sources the post cites (numbered "Sources" list, JSON-LD citation). */
	sources: z.array(SourceSchema).max(20).default([]),
	/** The closing call to action: an id from the site profile's CTAs (null: the profile's first CTA). */
	cta: CtaIdSchema.nullable().default(null),
});
export type Draft = z.infer<typeof DraftSchema>;
export type DraftInput = z.input<typeof DraftSchema>;

export const PostSchema = z.object({
	id: z.uuid(),
	siteId: z.uuid(),
	keywordId: z.uuid().nullable(),
	state: PostStateSchema,
	slug: z.string().nullable(),
	title: z.string().nullable(),
	storeId: z.string().nullable(),
	url: z.string().nullable(),
	publishedAt: z.iso.datetime().nullable(),
	createdAt: z.iso.datetime(),
	updatedAt: z.iso.datetime(),
});
export type Post = z.infer<typeof PostSchema>;
