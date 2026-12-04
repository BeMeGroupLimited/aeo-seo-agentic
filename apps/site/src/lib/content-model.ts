// The posts content model as the theme reads it. CONTENT_MODEL.md is the
// contract the engine's EmDash ContentStore adapter writes against; this file
// is the same contract in code. Keep the two in step.
//
// The store accepts any Portable Text block with a `_type` (EmDash validates
// portableText loosely), so the theme validates each custom block when it
// renders. A block that does not match its shape is skipped and logged, never
// rendered half-broken.
import { z } from "zod";

export const TEMPLATES = ["answer", "compare", "howto", "glossary", "best", "stats"] as const;
export type Template = (typeof TEMPLATES)[number];

/** JSON-LD types a post may ask for, beyond BlogPosting and BreadcrumbList (always on). */
export const OPTIONAL_JSON_LD_TYPES = ["FAQPage", "HowTo", "DefinedTerm", "ItemList"] as const;
export type OptionalJsonLdType = (typeof OPTIONAL_JSON_LD_TYPES)[number];

/** Optional types each template emits when the post does not list any. */
export const TEMPLATE_JSON_LD_DEFAULTS: Record<Template, OptionalJsonLdType[]> = {
	answer: ["FAQPage"],
	compare: ["FAQPage"],
	howto: ["FAQPage", "HowTo"],
	glossary: ["FAQPage", "DefinedTerm"],
	best: ["FAQPage", "ItemList"],
	stats: ["FAQPage"],
};

const text = (max: number) => z.string().trim().min(1).max(max);
const httpsUrl = z.string().url().max(500).refine((value) => /^https?:\/\//.test(value), "must be an http(s) URL");
/** A link target inside a post: a client-domain path or an http(s) URL. */
const linkHref = z
	.string()
	.max(500)
	.refine((value) => /^\/(?!\/)/.test(value) || /^https?:\/\//.test(value) || /^#[\w-]+$/.test(value), "must be a root-relative path or an http(s) URL");

const keyed = { _key: z.string().max(64).optional() };

export const dataTableBlock = z.object({
	_type: z.literal("dataTable"),
	...keyed,
	caption: text(200).optional(),
	columns: z.array(text(80)).min(1).max(8),
	rows: z.array(z.array(z.string().max(300))).min(1).max(50),
	/** When true, the first cell of each row is a row header. */
	rowHeaders: z.boolean().optional(),
});

export const calloutBlock = z
	.object({
		_type: z.literal("callout"),
		...keyed,
		tone: z.enum(["takeaway", "note", "warning"]).default("note"),
		title: text(120).optional(),
		text: text(600).optional(),
		points: z.array(text(300)).min(1).max(8).optional(),
	})
	.refine((block) => block.text || block.points, "a callout needs text or points");

export const stepsBlock = z.object({
	_type: z.literal("steps"),
	...keyed,
	title: text(120).optional(),
	/** ISO 8601 duration for the whole task, e.g. "PT10M". */
	totalTime: z.string().regex(/^P(?:\d+D)?(?:T(?:\d+H)?(?:\d+M)?(?:\d+S)?)?$/).optional(),
	items: z
		.array(z.object({ ...keyed, name: text(120), text: text(800) }))
		.min(2)
		.max(20),
});

export const comparisonBlock = z
	.object({
		_type: z.literal("comparison"),
		...keyed,
		caption: text(200).optional(),
		/** The things compared: the column headings after the feature column. */
		items: z.array(text(60)).min(2).max(4),
		rows: z
			.array(z.object({ ...keyed, feature: text(120), values: z.array(z.string().max(200)) }))
			.min(1)
			.max(30),
		verdict: text(600).optional(),
	})
	.refine((block) => block.rows.every((row) => row.values.length === block.items.length), "each row needs one value per item");

export const definitionBlock = z.object({
	_type: z.literal("definition"),
	...keyed,
	term: text(80),
	text: text(600),
	aliases: z.array(text(80)).max(6).optional(),
});

export const rankedListBlock = z.object({
	_type: z.literal("rankedList"),
	...keyed,
	title: text(120).optional(),
	items: z
		.array(
			z.object({
				...keyed,
				name: text(120),
				text: text(1000),
				/** Who or what this pick suits best, one short phrase. */
				bestFor: text(120).optional(),
				url: linkHref.optional(),
			}),
		)
		.min(2)
		.max(20),
});

export const statBlock = z.object({
	_type: z.literal("stat"),
	...keyed,
	/** The figure as it should read, e.g. "2,400+" or "3 to 5 days". */
	value: text(40),
	label: text(160),
	source: z.object({ title: text(160), url: httpsUrl }),
	/** When the figure was stated or measured (ISO date), if known. */
	asOf: z.iso.date().optional(),
});

export const ctaBlock = z.object({
	_type: z.literal("cta"),
	...keyed,
	/** Id of one of the site profile's ctas. */
	ctaId: z.string().regex(/^[a-z0-9][a-z0-9-]{0,39}$/),
});

export const CUSTOM_BLOCKS = {
	dataTable: dataTableBlock,
	callout: calloutBlock,
	steps: stepsBlock,
	comparison: comparisonBlock,
	definition: definitionBlock,
	rankedList: rankedListBlock,
	stat: statBlock,
	cta: ctaBlock,
} as const;

export type DataTableBlock = z.output<typeof dataTableBlock>;
export type CalloutBlock = z.output<typeof calloutBlock>;
/** Heading level for item names, set by the theme (see prepareBody). Not stored. */
type WithItemHeading = { itemHeading?: 2 | 3 };
export type StepsBlock = z.output<typeof stepsBlock> & WithItemHeading;
export type ComparisonBlock = z.output<typeof comparisonBlock>;
export type DefinitionBlock = z.output<typeof definitionBlock>;
export type RankedListBlock = z.output<typeof rankedListBlock> & WithItemHeading;
export type StatBlock = z.output<typeof statBlock>;
export type CtaBlock = z.output<typeof ctaBlock>;
/** Consecutive `stat` blocks, grouped by the theme for layout. Not stored. */
export interface StatGroupBlock {
	_type: "statGroup";
	_key: string;
	items: StatBlock[];
}

/** Standard Portable Text that renders as is (EmDash's built-in renderers). */
const PASS_THROUGH = new Set(["block", "code", "break", "pullquote"]);

export const faqItem = z.object({ question: text(200), answer: text(1200) });
export const sourceItem = z.object({
	title: text(200),
	url: httpsUrl,
	publisher: z.string().trim().max(120).nullish(),
});

export type FaqItem = z.output<typeof faqItem>;
export type SourceItem = z.output<typeof sourceItem>;

export interface PostView {
	id: string;
	slug: string;
	title: string;
	template: Template;
	answer: string;
	body: Array<Record<string, unknown>>;
	faq: FaqItem[];
	sources: SourceItem[];
	ctaId: string | null;
	jsonLdTypes: OptionalJsonLdType[];
	publishedAt: Date | null;
	updatedAt: Date | null;
	seo: { title: string | null; description: string | null; noIndex: boolean };
	/** Structured blocks after validation, for JSON-LD and template summaries. */
	blocks: {
		steps: StepsBlock[];
		definitions: DefinitionBlock[];
		rankedLists: RankedListBlock[];
		stats: StatBlock[];
	};
}

function warn(slug: string, what: string, issues: z.ZodError): void {
	console.warn(`[content] post "${slug}": skipped ${what}: ${issues.issues.map((i) => `${i.path.join(".")} ${i.message}`).join("; ")}`);
}

function validList<T>(slug: string, what: string, value: unknown, schema: z.ZodType<T>): T[] {
	if (!Array.isArray(value)) return [];
	const out: T[] = [];
	value.forEach((item, index) => {
		const parsed = schema.safeParse(item);
		if (parsed.success) out.push(parsed.data);
		else warn(slug, `${what}[${index}]`, parsed.error);
	});
	return out;
}

function toDate(value: unknown): Date | null {
	if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;
	if (typeof value === "string" && value) {
		const date = new Date(value);
		return Number.isNaN(date.getTime()) ? null : date;
	}
	return null;
}

/**
 * Validate and prepare the body for rendering:
 * - custom blocks are validated against their shape; invalid ones are dropped;
 * - only safe built-in types pass (no raw HTML, iframes, embeds or uploaded
 *   media, which the client domain cannot reach in the MVP);
 * - h1 becomes h2 (the title is the page's only h1) and h4-h6 become h3;
 * - consecutive `stat` blocks are grouped into one `statGroup` for layout.
 */
function prepareBody(slug: string, value: unknown): { body: Array<Record<string, unknown>>; blocks: PostView["blocks"] } {
	const blocks: PostView["blocks"] = { steps: [], definitions: [], rankedLists: [], stats: [] };
	const body: Array<Record<string, unknown>> = [];
	if (!Array.isArray(value)) return { body, blocks };
	// Heading order: a steps or ranked list block with no title of its own,
	// before any h2 in the body, puts its item names at h2 instead of h3.
	let seenH2 = false;
	value.forEach((raw, index) => {
		if (!raw || typeof raw !== "object") return;
		const node = raw as Record<string, unknown>;
		const type = node._type;
		if (typeof type !== "string") return;
		const key = typeof node._key === "string" ? node._key : `b${index}`;
		if (type in CUSTOM_BLOCKS) {
			const parsed = CUSTOM_BLOCKS[type as keyof typeof CUSTOM_BLOCKS].safeParse(node);
			if (!parsed.success) {
				warn(slug, `body[${index}] (${type})`, parsed.error);
				return;
			}
			const block = { ...parsed.data, _key: key } as Record<string, unknown> & { _type: string; title?: string };
			if (block._type === "steps" || block._type === "rankedList") {
				block.itemHeading = block.title || seenH2 ? 3 : 2;
				if (block.title) seenH2 = true;
			}
			if (block._type === "steps") blocks.steps.push(block as unknown as StepsBlock);
			if (block._type === "definition") blocks.definitions.push(block as unknown as DefinitionBlock);
			if (block._type === "rankedList") blocks.rankedLists.push(block as unknown as RankedListBlock);
			if (block._type === "stat") {
				blocks.stats.push(block as unknown as StatBlock);
				const last = body.at(-1) as StatGroupBlock | undefined;
				if (last?._type === "statGroup") last.items.push(block as unknown as StatBlock);
				else body.push({ _type: "statGroup", _key: `${key}-group`, items: [block] } satisfies StatGroupBlock as unknown as Record<string, unknown>);
				return;
			}
			body.push(block);
			return;
		}
		if (!PASS_THROUGH.has(type)) {
			console.warn(`[content] post "${slug}": skipped body[${index}]: block type "${type}" is not rendered`);
			return;
		}
		if (type === "block") {
			const style = typeof node.style === "string" ? node.style : "normal";
			const mapped = style === "h1" ? "h2" : /^h[4-6]$/.test(style) ? "h3" : style;
			if (mapped === "h2") seenH2 = true;
			body.push({ ...node, _key: key, style: mapped });
			return;
		}
		body.push({ ...node, _key: key });
	});
	return { body, blocks };
}

/** Turn an EmDash entry's data into the view the templates render. */
export function toPostView(entry: { id: string; data: Record<string, unknown> }): PostView {
	const data = entry.data;
	const slug = String(data.slug ?? entry.id);
	const template = (TEMPLATES as readonly string[]).includes(String(data.template)) ? (data.template as Template) : "answer";
	const { body, blocks } = prepareBody(slug, data.body);
	const seo = (data.seo ?? {}) as Record<string, unknown>;
	const requested = Array.isArray(data.json_ld_types)
		? (data.json_ld_types.filter((t) => (OPTIONAL_JSON_LD_TYPES as readonly unknown[]).includes(t)) as OptionalJsonLdType[])
		: [];
	return {
		id: entry.id,
		slug,
		title: String(data.title ?? ""),
		template,
		answer: typeof data.answer === "string" ? data.answer.trim() : "",
		body,
		faq: validList(slug, "faq", data.faq, faqItem),
		sources: validList(slug, "sources", data.sources, sourceItem),
		ctaId: typeof data.cta === "string" && data.cta ? data.cta : null,
		jsonLdTypes: requested.length > 0 ? requested : TEMPLATE_JSON_LD_DEFAULTS[template],
		publishedAt: toDate(data.publishedAt),
		updatedAt: toDate(data.last_updated) ?? toDate(data.updatedAt),
		seo: {
			title: typeof seo.title === "string" && seo.title ? seo.title : null,
			description: typeof seo.description === "string" && seo.description ? seo.description : null,
			noIndex: seo.noIndex === true,
		},
		blocks,
	};
}
