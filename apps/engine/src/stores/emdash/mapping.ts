/**
 * DraftToStoreMapping: how a Draft becomes an EmDash `posts` entry. The
 * default (`contentModelMapping`) targets the production content model in
 * `apps/site/CONTENT_MODEL.md` exactly: snake_case fields, Portable Text
 * custom blocks (`dataTable`, `callout`, `steps`, `comparison`, `definition`,
 * `rankedList`, `stat`, `cta`), the FAQ and sources repeaters, `cta`,
 * `last_updated`, `json_ld_types`, and the SEO panel (`seo.title`,
 * `seo.description`). The canonical URL is never sent: it comes from the site
 * profile.
 */
import { READER_JSON_LD_TYPES, themeHref, type Block, type Draft, type Site } from "@aeo/contracts";

export interface StoreEntry {
	/** EmDash collection slug. */
	collection: string;
	slug: string;
	/** Field values, by the collection's field slugs. */
	data: Record<string, unknown>;
	seo?: { title?: string | null; description?: string | null; noIndex?: boolean };
}

export interface DraftToStoreMapping {
	/** EmDash collection the posts live in. */
	collection: string;
	toEntry(site: Site, draft: Draft, now?: Date): StoreEntry;
	/** The title as stored, to report back in `list`. */
	titleOf(data: Record<string, unknown>): string;
}

// --- Portable Text

type Span = { _type: "span"; _key: string; text: string; marks: string[] };
type PtBlock = {
	_type: "block";
	_key: string;
	style: string;
	markDefs: { _type: "link"; _key: string; href: string }[];
	children: Span[];
	listItem?: "bullet" | "number";
	level?: number;
};
type CustomBlock = { _type: string; _key: string; [field: string]: unknown };
export type PortableTextNode = PtBlock | CustomBlock;

const clip = (s: string, max: number) => (s.length > max ? `${s.slice(0, max - 1).trimEnd()}…` : s);

function keyer() {
	let n = 0;
	return (p: string) => `${p}${(n++).toString(36)}`;
}

/** Drop undefined fields so the stored JSON stays clean. */
function compact<T extends Record<string, unknown>>(o: T): T {
	return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as T;
}

/** Links inside a post: same-domain URLs become root-relative paths, as the content model asks. */
function postHref(href: string, domain: string): string {
	if (/^\/(?!\/)/.test(href)) return href;
	return themeHref(href, domain) ?? href;
}

export function toPortableText(draft: Draft, domain: string): PortableTextNode[] {
	const key = keyer();
	const block = (text: string, style = "normal", extra: Partial<PtBlock> = {}): PtBlock => ({
		_type: "block",
		_key: key("b"),
		style,
		markDefs: [],
		children: [{ _type: "span", _key: key("s"), text, marks: [] }],
		...extra,
	});
	const custom = (type: string, fields: Record<string, unknown>): CustomBlock => ({ _type: type, _key: key("c"), ...compact(fields) });
	const keyed = <T extends Record<string, unknown>>(items: T[]) => items.map((it) => ({ _key: key("i"), ...compact(it) }));
	const out: PortableTextNode[] = [];

	const emit = (b: Block) => {
		switch (b.type) {
			case "paragraph":
				out.push(block(b.text));
				break;
			case "heading":
				out.push(block(b.text, b.level === 2 ? "h3" : "h4"));
				break;
			case "list":
				for (const item of b.items) out.push(block(item, "normal", { listItem: b.ordered ? "number" : "bullet", level: 1 }));
				break;
			case "quote":
				out.push(block(b.cite ? `${b.text} (${b.cite})` : b.text, "blockquote"));
				break;
			case "table": {
				const t = draft.tables[b.tableIndex];
				if (!t || t.columns.length === 0 || t.rows.length === 0) break;
				out.push(custom("dataTable", { caption: t.caption ? clip(t.caption, 200) : undefined, columns: t.columns.slice(0, 8).map((c) => clip(c, 80)), rows: t.rows.slice(0, 50).map((r) => r.map((c) => clip(c, 300))) }));
				break;
			}
			case "dataTable":
				out.push(custom("dataTable", { caption: b.caption, columns: b.columns, rows: b.rows, rowHeaders: b.rowHeaders }));
				break;
			case "callout":
				out.push(custom("callout", { tone: b.tone, title: b.title, text: b.text, points: b.points }));
				break;
			case "steps":
				out.push(custom("steps", { title: b.title, totalTime: b.totalTime, items: keyed(b.items) }));
				break;
			case "comparison":
				out.push(custom("comparison", { caption: b.caption, items: b.items, rows: keyed(b.rows), verdict: b.verdict }));
				break;
			case "definition":
				out.push(custom("definition", { term: b.term, text: b.text, aliases: b.aliases }));
				break;
			case "rankedList":
				out.push(custom("rankedList", { title: b.title, items: keyed(b.items.map((i) => ({ ...i, url: i.url ? postHref(i.url, domain) : undefined }))) }));
				break;
			case "stat":
				out.push(custom("stat", { value: b.value, label: b.label, source: { title: b.source.title, url: b.source.url }, asOf: b.asOf }));
				break;
			case "cta":
				out.push(custom("cta", { ctaId: b.ctaId }));
				break;
		}
	};
	for (const s of draft.sections) {
		out.push(block(s.heading, "h2"));
		s.blocks.forEach(emit);
	}
	// The draft's link lists become a short "Related reading" list with link marks.
	const seen = new Set<string>();
	const links = [...draft.links.internal, ...draft.links.outbound].filter((l) => {
		const href = postHref(l.href, domain);
		if (seen.has(href)) return false;
		seen.add(href);
		return true;
	});
	if (links.length) {
		out.push(block("Related reading", "h2"));
		for (const l of links) {
			const mk = key("l");
			out.push({
				_type: "block",
				_key: key("b"),
				style: "normal",
				listItem: "bullet",
				level: 1,
				markDefs: [{ _type: "link", _key: mk, href: postHref(l.href, domain) }],
				children: [{ _type: "span", _key: key("s"), text: l.anchor, marks: [mk] }],
			});
		}
	}
	return out;
}

/** The production content model (apps/site/CONTENT_MODEL.md). */
export const contentModelMapping: DraftToStoreMapping = {
	collection: "posts",
	toEntry(site, draft, now = new Date()) {
		const jsonLd = draft.jsonLdTypes.filter((t): t is (typeof READER_JSON_LD_TYPES)[number] => (READER_JSON_LD_TYPES as readonly string[]).includes(t));
		const data: Record<string, unknown> = {
			title: clip(draft.title, 120),
			template: draft.template,
			answer: clip(draft.answer, 600),
			body: toPortableText(draft, site.profile.domain),
			faq: draft.faq.slice(0, 12).map((f) => ({ question: clip(f.question, 200), answer: clip(f.answer, 1200) })),
			sources: draft.sources.slice(0, 20).map((s) => compact({ title: s.title, url: s.url, publisher: s.publisher })),
			last_updated: now.toISOString(),
			json_ld_types: [...new Set(jsonLd)],
		};
		data.cta = draft.cta ?? null;
		return {
			collection: "posts",
			slug: draft.slug,
			data,
			seo: { title: draft.meta.title ?? null, description: draft.meta.description, noIndex: false },
		};
	},
	titleOf(data) {
		return typeof data.title === "string" ? data.title : "";
	},
};
