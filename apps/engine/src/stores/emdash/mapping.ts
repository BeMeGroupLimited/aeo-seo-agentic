/**
 * DraftToStoreMapping: how a Draft becomes an EmDash `posts` entry. The
 * default targets the M0 spike seed (`infra/spike/site/seed/seed.json`):
 * `title`, `summary` (the answer), `body` (Portable Text) and the `faq`
 * repeater, plus the SEO panel. The production content model from the reader
 * theme (`apps/site/CONTENT_MODEL.md`) plugs in as another mapping.
 */
import type { Block, Draft, Site } from "@aeo/contracts";

export interface StoreEntry {
	/** EmDash collection slug. */
	collection: string;
	slug: string;
	/** Field values, by the collection's field slugs. */
	data: Record<string, unknown>;
	seo?: { title?: string | null; description?: string | null };
}

export interface DraftToStoreMapping {
	/** EmDash collection the posts live in. */
	collection: string;
	toEntry(site: Site, draft: Draft): StoreEntry;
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

function keyer() {
	let n = 0;
	return (p: string) => `${p}${(n++).toString(36)}`;
}

export function toPortableText(draft: Draft): PtBlock[] {
	const key = keyer();
	const block = (text: string, style = "normal", extra: Partial<PtBlock> = {}): PtBlock => ({
		_type: "block",
		_key: key("b"),
		style,
		markDefs: [],
		children: [{ _type: "span", _key: key("s"), text, marks: [] }],
		...extra,
	});
	const out: PtBlock[] = [];
	const table = (i: number) => {
		const t = draft.tables[i];
		if (!t) return;
		if (t.caption) out.push(block(t.caption, "h4"));
		for (const row of t.rows) {
			out.push(block(row.map((cell, c) => (t.columns[c] ? `${t.columns[c]}: ${cell}` : cell)).join(" · "), "normal", { listItem: "bullet", level: 1 }));
		}
	};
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
			case "table":
				table(b.tableIndex);
				break;
		}
	};
	for (const s of draft.sections) {
		out.push(block(s.heading, "h2"));
		s.blocks.forEach(emit);
	}
	const links = [...draft.links.internal, ...draft.links.outbound];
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
				markDefs: [{ _type: "link", _key: mk, href: l.href }],
				children: [{ _type: "span", _key: key("s"), text: l.anchor, marks: [mk] }],
			});
		}
	}
	return out;
}

/** Default mapping onto the M0 spike seed fields. */
export const m0SeedMapping: DraftToStoreMapping = {
	collection: "posts",
	toEntry(_site, draft) {
		return {
			collection: "posts",
			slug: draft.slug,
			data: {
				title: draft.title,
				summary: draft.answer,
				body: toPortableText(draft),
				faq: draft.faq.map((f) => ({ question: f.question, answer: f.answer })),
			},
			seo: { title: draft.title, description: draft.meta.description },
		};
	},
	titleOf(data) {
		return typeof data.title === "string" ? data.title : "";
	},
};
