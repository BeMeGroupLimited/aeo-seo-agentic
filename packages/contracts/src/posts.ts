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

/** Structured blocks; the writer never emits HTML. */
export const BlockSchema = z.discriminatedUnion("type", [
	z.object({ type: z.literal("paragraph"), text: z.string().min(1) }),
	z.object({ type: z.literal("heading"), level: z.union([z.literal(2), z.literal(3)]), text: z.string().min(1) }),
	z.object({ type: z.literal("list"), ordered: z.boolean(), items: z.array(z.string().min(1)).min(1) }),
	z.object({ type: z.literal("quote"), text: z.string().min(1), cite: z.string().optional() }),
	z.object({ type: z.literal("table"), tableIndex: z.int().min(0) }),
]);
export type Block = z.infer<typeof BlockSchema>;

export const LinkSchema = z.object({ href: z.string().min(1), anchor: z.string().min(1) });

export const DraftSchema = z.object({
	template: z.enum(DRAFT_TEMPLATES),
	slug: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
	title: z.string().min(1).max(120),
	/** Canonical URL is not here: it comes from the site profile. */
	meta: z.object({ description: z.string().min(1).max(320) }),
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
