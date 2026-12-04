/**
 * Writing craft shared by the writer and the reviser: the template guides,
 * evidence references, and a cheap deterministic lint that catches what would
 * otherwise fail a gate or lose review points (answer length, citations the
 * writer was not given, numbers that are in no chunk, FAQ that repeats the
 * headings, filler, a repeated answer section).
 */
import type { Draft, DraftTemplate, GateThresholds } from "@aeo/contracts";
import { untrusted } from "../model/untrusted.ts";
import { blockText, draftBlocks, draftText, wordCount } from "./content.ts";
import type { EvidenceChunk } from "./ports.ts";

export const JSON_LD_HINT: Record<DraftTemplate, string> = {
	answer: '["Article", "FAQPage"]',
	compare: '["Article", "FAQPage"]',
	howto: '["HowTo", "FAQPage"]',
	glossary: '["DefinedTerm", "Article", "FAQPage"]',
	best: '["ItemList", "Article", "FAQPage"]',
	stats: '["Article", "FAQPage"]',
};

/** The structure each template carries, as custom blocks the reader theme renders (apps/site/CONTENT_MODEL.md). */
export const TEMPLATE_GUIDE: Record<DraftTemplate, string> = {
	answer:
		'Template "answer": paragraphs under clear headings, each heading a follow-up question the reader has. Add one {"type":"callout","tone":"takeaway","points":[...]} block with 2 to 4 key takeaways near the top; takeaways add something, they do not restate the answer.',
	compare:
		'Template "compare": include exactly one {"type":"comparison","items":[...],"rows":[{"feature":"...","values":[...]}],"verdict":"..."} block. "items" are the 2 to 4 things compared; every row has one value per item, in the same order. Be fair: describe another product or approach only with what the knowledge chunks say about it; where they say nothing, compare approaches or categories (for example "manual replies" vs "an AI agent") rather than named competitors, or write "Not stated" in the cell. Never invent a competitor\'s features, prices or limits. Then explain the differences in paragraphs, including where the site\'s product is not the best fit.',
	howto:
		'Template "howto": include exactly one {"type":"steps","items":[{"name":"...","text":"..."}]} block with 3 to 10 steps in order; each name is a short imperative ("Open Settings"), each text says exactly what to do. Add "totalTime" (ISO 8601, e.g. "PT10M") only when the knowledge states it. Only describe steps the knowledge supports.',
	glossary:
		'Template "glossary": open the first section with one {"type":"definition","term":"...","text":"...","aliases":[...]} block that defines the term in one or two sentences, then explain context, examples and limits in paragraphs. The definition is general (what the term means anywhere); the product comes in later as one example.',
	best:
		'Template "best": include exactly one {"type":"rankedList","items":[{"name":"...","text":"...","bestFor":"..."}]} block with 3 to 10 picks, best first. Be fair: an item may be a named product only when the knowledge chunks describe it; otherwise make the items approaches, setups or selection criteria (for example "An AI agent that replies in your voice"). Never invent another product\'s features, prices or ratings. Give the reader criteria that apply to any option, and say where the site\'s product fits and where it does not. An item "url" may only be one of the internal link targets or a page on an allowed outbound domain.',
	stats:
		'Template "stats": include at least 3 {"type":"stat","value":"...","label":"...","source":{"title":"...","url":"..."}} blocks. Every figure comes from the knowledge chunks, is also listed in "claims", and its source URL is a page on the site\'s own domain or an allowed outbound domain (use the chunk\'s source page when it has one). Never a figure without a source.',
};

/** Rules every draft follows, beyond the rubric. */
export function craftRules(g: GateThresholds): string[] {
	return [
		`"answer" is ${g.answerMinWords} to ${g.answerMaxWords} words (aim for ${Math.round((g.answerMinWords + g.answerMaxWords) / 2)}; count them). Its first sentence answers the query outright. Sections build on it; never repeat it as a "short answer", "summary" or "TL;DR" section.`,
		"No filler: never write \"In this article\", \"In this guide\", \"In today's world\", \"Let's dive in\", \"In conclusion\" or similar. Start every section with substance.",
		"No em dashes anywhere (use a comma, colon or full stop). No exclamation marks. No Markdown, no HTML: all text is plain text.",
		"FAQ: 3 to 5 questions a reader would still have after the sections. Each one is different from every section heading and from the query.",
		`"claims": each factual statement about the product, company, prices or market, with the refs of the knowledge chunks that state it. Prefer 4 to 8 well-supported claims; a claim states only what its chunks say (no extra detail, no rounding, no new numbers).`,
		"Numbers: write a number (price, percentage, count, duration, date) only when a knowledge chunk states it. Otherwise describe it without a number.",
		'"cta": the call to action that matches this reader\'s question (for example a sign-up for someone ready to try, pricing for a cost question).',
	];
}

// --- evidence references

/**
 * The writer cites short refs ("K1", "K2") rather than UUIDs: they are hard to
 * mistype and impossible to confuse with an untrusted-data nonce. The engine
 * maps them back to chunk ids; anything it was not given stays as written and
 * fails the facts gate as an unknown chunk.
 */
export interface EvidenceRefs {
	chunks: EvidenceChunk[];
	refOf: Map<string, string>; // chunk id → ref
	idOf: Map<string, string>; // ref → chunk id
}

export function evidenceRefs(chunks: EvidenceChunk[]): EvidenceRefs {
	const refOf = new Map<string, string>();
	const idOf = new Map<string, string>();
	chunks.forEach((c, i) => {
		const ref = `K${i + 1}`;
		refOf.set(c.id, ref);
		idOf.set(ref, c.id);
	});
	return { chunks, refOf, idOf };
}

export function evidenceBlock(refs: EvidenceRefs): string {
	if (refs.chunks.length === 0) return "(no knowledge chunks found)";
	return refs.chunks
		.map((c) =>
			untrusted(
				`knowledge:${c.source}:${refs.refOf.get(c.id)}`,
				`ref: ${refs.refOf.get(c.id)}\nsource: ${c.source}${c.sourceRef && /^https?:\/\//.test(c.sourceRef) ? `\nsource page: ${c.sourceRef}` : ""}\n${c.text}`,
			),
		)
		.join("\n\n");
}

export const REF_RULE =
	'Each knowledge chunk has a ref on its "ref:" line (K1, K2, ...). In "claims", "chunkIds" lists those refs exactly as written, and only refs that were given; never a nonce attribute of an <untrusted_data> tag, never an invented ref.';

/** Map refs (or chunk ids the writer copied) to chunk ids; unknown citations stay as written. */
export function resolveCitations(draft: Draft, refs: EvidenceRefs): Draft {
	const resolve = (c: string) => {
		const t = c.trim();
		return refs.idOf.get(t.toUpperCase()) ?? t;
	};
	return { ...draft, claims: draft.claims.map((cl) => ({ ...cl, chunkIds: [...new Set(cl.chunkIds.map(resolve))] })) };
}

/** The draft with chunk ids shown as refs, for the reviser. */
export function withRefs(draft: Draft, refs: EvidenceRefs): Draft {
	return { ...draft, claims: draft.claims.map((cl) => ({ ...cl, chunkIds: cl.chunkIds.map((id) => refs.refOf.get(id) ?? id) })) };
}

// --- dashes

const SKIP_KEYS = new Set(["href", "url", "slug", "chunkIds", "ctaId", "cta", "template", "jsonLdTypes", "totalTime", "asOf"]);

/** Replace em dashes (and spaced en dashes) in reader-facing text; number ranges such as 5–180 keep their en dash. */
export function stripEmDashes<T>(value: T): T {
	const fix = (s: string) =>
		s
			.replace(/\s*—\s*/g, ", ")
			.replace(/\s+–\s+/g, ", ")
			.replace(/,\s*,/g, ",")
			.replace(/^,\s*/, "");
	const walk = (v: unknown, key?: string): unknown => {
		if (key && SKIP_KEYS.has(key)) return v;
		if (typeof v === "string") return fix(v);
		if (Array.isArray(v)) return v.map((x) => walk(x));
		if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x, k)]));
		return v;
	};
	return walk(value) as T;
}

// --- lint

export interface LintIssue {
	code: string;
	message: string;
}

const FILLER = ["in this article", "in this guide", "in this post", "in today s", "let s dive", "without further ado", "in conclusion", "in summary"];
const REPEAT_HEADING = /\b(short answer|quick answer|tl dr|tldr|the answer|in short|summary|bottom line)\b/;

const norm = (s: string) => ` ${s.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, " ").trim()} `;
const words = (s: string) => new Set(norm(s).trim().split(" ").filter((w) => w.length > 2));

function overlap(a: string, b: string): number {
	const A = words(a);
	const B = words(b);
	if (!A.size || !B.size) return 0;
	let n = 0;
	for (const w of A) if (B.has(w)) n++;
	return n / Math.min(A.size, B.size);
}

/** Significant numbers in text: 10 and up, or with %, $, or a decimal point. Years are left out. */
export function numbersIn(text: string): string[] {
	const out: string[] = [];
	for (const m of text.matchAll(/(\$|€|£)?\s?(\d[\d,]*(?:\.\d+)?)\s?(%|percent)?/g)) {
		const raw = m[2]!.replace(/,/g, "").replace(/\.0+$/, "");
		const n = Number(raw);
		if (!Number.isFinite(n)) continue;
		const marked = Boolean(m[1] || m[3] || raw.includes("."));
		if (!marked && n < 10) continue;
		if (!marked && n >= 1900 && n <= 2100) continue;
		out.push(raw);
	}
	return out;
}

/**
 * Deterministic checks on a draft before it goes to the gates. Each issue is
 * something the writer can fix in one pass; the write job asks for that one
 * fix round when any issue is found.
 */
export function lintDraft(draft: Draft, opts: { thresholds: GateThresholds; refs: EvidenceRefs; query: string }): LintIssue[] {
	const issues: LintIssue[] = [];
	const g = opts.thresholds;
	const n = wordCount(draft.answer);
	if (n < g.answerMinWords || n > g.answerMaxWords) {
		issues.push({ code: "answer_length", message: `"answer" has ${n} words; it must have ${g.answerMinWords} to ${g.answerMaxWords}. Rewrite it to about ${Math.round((g.answerMinWords + g.answerMaxWords) / 2)} words, answering the query in the first sentence.` });
	}
	const given = new Set(opts.refs.chunks.map((c) => c.id));
	draft.claims.forEach((c, i) => {
		const bad = c.chunkIds.filter((id) => !given.has(id));
		if (bad.length) issues.push({ code: "unknown_citation", message: `claim ${i} ("${c.text.slice(0, 80)}") cites ${bad.join(", ")}, which is not a ref you were given. Cite a given ref that states it, or remove the claim and the statement.` });
		if (c.chunkIds.length === 0) issues.push({ code: "uncited_claim", message: `claim ${i} ("${c.text.slice(0, 80)}") cites no ref. Cite the ref that states it, or remove the claim and the statement.` });
	});
	if (draft.claims.length < g.minClaims) issues.push({ code: "too_few_claims", message: `list at least ${g.minClaims} claims about the product with the refs that support them.` });

	const evidence = new Set(numbersIn([opts.query, ...opts.refs.chunks.map((c) => c.text)].join("\n")));
	const text = [draftText(draft), ...draftBlocks(draft).flatMap((b) => (b.type === "stat" ? [b.value] : []))].join("\n");
	const unknown = [...new Set(numbersIn(text).filter((x) => !evidence.has(x)))];
	if (unknown.length) issues.push({ code: "number_not_in_evidence", message: `these numbers are in no knowledge chunk: ${unknown.slice(0, 10).join(", ")}. Remove them or replace them with what the chunks state.` });

	const lower = norm(draftText(draft));
	const filler = FILLER.filter((f) => lower.includes(` ${f} `));
	if (filler.length) issues.push({ code: "filler", message: `remove filler phrases: ${filler.map((f) => `"${f}"`).join(", ")}.` });

	const headings = draft.sections.map((s) => s.heading);
	for (const s of draft.sections) {
		const body = s.blocks.flatMap(blockText).join(" ");
		const restates = wordCount(body) >= 12 && overlap(draft.answer, body) >= 0.8 && wordCount(body) < wordCount(draft.answer) * 2;
		if (REPEAT_HEADING.test(norm(s.heading)) || restates) {
			issues.push({ code: "answer_repeated", message: `section "${s.heading}" repeats the answer. Remove it or replace it with something new.` });
		}
	}
	for (const f of draft.faq) {
		const same = headings.find((h) => overlap(f.question, h) >= 0.75);
		if (same || overlap(f.question, opts.query) >= 0.9) issues.push({ code: "faq_repeats_heading", message: `FAQ question "${f.question}" repeats ${same ? `the heading "${same}"` : "the query"}. Replace it with a question the post does not already answer.` });
	}
	return issues;
}
