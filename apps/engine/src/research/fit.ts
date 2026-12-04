/**
 * Template fit: does the site's knowledge support the post type research
 * proposes? A `stats` post needs figures and a `compare`/`best` post needs
 * evidence about the things it compares; without them the writer is set up
 * to fail the facts or review gate. Research proposes `answer` instead and
 * stores why in the score breakdown (`templateFit`).
 *
 *   stats          ≥ 3 distinct figures in knowledge chunks relevant to the question
 *   compare        each compared side (split on vs, versus, or, than, compared to) has a relevant chunk;
 *                  when no sides can be read from the question, ≥ 2 relevant chunks
 *   best           ≥ 2 relevant chunks
 *   other          kept as proposed
 *
 * Relevant chunk: retrieved for the question (knowledge `retrieve`, evidence
 * only) AND sharing the question's topic words: at least two (all of them when
 * it has fewer). For stats, figures must be about the question's own subject,
 * so the bar is higher: the words the site uses everywhere (in 30% or more of
 * its facts, e.g. the product or platform name) do not count, and all but one
 * of the remaining topic words must match. On BeMe this stops the product's
 * own agency plan prices from counting as figures for "How much does an
 * OnlyFans chatting agency take?".
 */
import type { KeywordTemplate, TemplateFit } from "@aeo/contracts";
import { contentTokens } from "./text.ts";

export const MIN_FIGURES = 3;
export const MIN_BEST_CHUNKS = 2;
/** Chunks retrieved per question (and per compared side). */
export const FIT_K = 10;

export interface FitChunk {
	id: string;
	text: string;
}

export type Retrieve = (query: string) => Promise<FitChunk[]>;

const UNIT =
	"percent|per ?cent|k|m|bn|million|billion|thousand|x|times|seconds?|secs?|minutes?|mins?|hours?|hrs?|days?|weeks?|months?|years?|credits?|users?|fans?|creators?|customers?|messages?|sales?|posts?|models?|members?|subscribers?|languages?|countries|platforms?|accounts?|tiers?|plans?";
// A currency amount, a percentage or multiplier, a number with a unit word, or a number with thousands separators.
const FIGURE = new RegExp(
	String.raw`(?:[$€£]\s?\d[\d,]*(?:\.\d+)?(?:\s?(?:k|m|bn|million|billion))?)|(?:\b\d[\d,]*(?:\.\d+)?\s?(?:%|×))|(?:\b\d[\d,]*(?:\.\d+)?[ -]?(?:${UNIT})\b)|(?:\b\d{1,3}(?:,\d{3})+\b)`,
	"gi",
);

/** Distinct figures (amounts, percentages, counts with a unit) in a text. Section numbers and bare years do not count. */
export function figuresIn(text: string): string[] {
	const out = new Set<string>();
	for (const m of text.matchAll(FIGURE)) out.add(m[0].toLowerCase().replace(/\s+/g, " ").trim());
	return [...out];
}

/** Two topic tokens match when equal, or one is a prefix of the other and the shorter has at least 4 letters ("chatt" / "chatter"). */
function tokenMatch(a: string, b: string): boolean {
	if (a === b) return true;
	const [s, l] = a.length <= b.length ? [a, b] : [b, a];
	return s.length >= 4 && l.startsWith(s);
}

function overlap(topic: Set<string>, text: string): number {
	const words = contentTokens(text);
	let hit = 0;
	for (const t of topic) for (const w of words) if (tokenMatch(t, w)) {
		hit++;
		break;
	}
	return hit;
}

/** A chunk is about the topic when it shares at least two of its words (all of them when it has fewer). */
export function isRelevant(topic: string, text: string): boolean {
	const t = contentTokens(topic);
	if (t.size === 0) return false;
	return overlap(t, text) >= Math.min(2, t.size);
}

/** Topic words in at least `share` of the site's facts (the product, platform and audience names). Empty below 5 facts. */
export function commonTokens(facts: readonly string[], share = 0.3): Set<string> {
	if (facts.length < 5) return new Set();
	const df = new Map<string, number>();
	for (const f of facts) for (const t of contentTokens(f)) df.set(t, (df.get(t) ?? 0) + 1);
	return new Set([...df].filter(([, n]) => n / facts.length >= share).map(([t]) => t));
}

/** Strict relevance for figures: the question's distinctive words (common ones left out), all but one matching, at least two. */
export function isAboutSubject(question: string, text: string, common: ReadonlySet<string>): boolean {
	const all = contentTokens(question);
	const distinct = new Set([...all].filter((t) => !common.has(t)));
	const t = distinct.size >= 2 ? distinct : all;
	if (t.size === 0) return false;
	return overlap(t, text) >= Math.min(t.size, Math.max(2, t.size - 1));
}

const SIDE_SPLIT = /\s+(?:vs\.?|versus|or|than|compared (?:to|with)|against)\s+/i;
const LEAD =
	/^(?:(?:which|what)\s+(?:is|are)\s+(?:better|best|cheaper)[,:]?\s+|(?:should|can|do|would)\s+(?:i|you|we|creators?|agencies)\s+(?:use|choose|pick|hire|get)\s+|is\s+it\s+better\s+to\s+(?:use|hire|get)\s+|(?:is|are)\s+)?/i;
const ARTICLE = /^(?:a|an|the|using|hiring)\s+/i;
const COMPARATIVE = /\s+(?:better|worse|cheaper|faster|safer|more \w+|less \w+)$/i;
const clean = (side: string) => side.trim().replace(ARTICLE, "").replace(/\s+for\s+.+$/i, "").replace(COMPARATIVE, "").trim();

/** The things a compare question compares ("X vs Y: what's the difference?" → X, Y); [] when it names fewer than two. */
export function comparedSides(question: string): string[] {
	const head = question.split(/[:?(]| - /)[0]!.trim();
	const between = head.match(/\bbetween\s+(.+?)\s+and\s+(.+)$/i);
	const parts = between ? [between[1]!, between[2]!] : head.replace(LEAD, "").split(SIDE_SPLIT);
	if (parts.length < 2) return [];
	return parts.map(clean).filter((p) => contentTokens(p).size > 0);
}

/**
 * Check a proposed template against the site's knowledge. Returns the template
 * to assign and the record stored in the score breakdown.
 */
export async function templateFit(question: string, proposed: KeywordTemplate, retrieve: Retrieve, opts: { common?: ReadonlySet<string> } = {}): Promise<TemplateFit> {
	if (proposed !== "stats" && proposed !== "compare" && proposed !== "best") return { proposed, assigned: proposed, reason: "no evidence check for this template" };
	const retrieved = await retrieve(question);
	const chunks = retrieved.filter((c) => isRelevant(question, c.text));

	if (proposed === "stats") {
		const about = retrieved.filter((c) => isAboutSubject(question, c.text, opts.common ?? new Set()));
		const figures = [...new Set(about.flatMap((c) => figuresIn(c.text)))];
		const ok = figures.length >= MIN_FIGURES;
		return {
			proposed,
			assigned: ok ? "stats" : "answer",
			reason: ok ? `the knowledge has ${figures.length} relevant figures` : `a stats post needs ${MIN_FIGURES} relevant figures; the knowledge has ${figures.length}`,
			relevantChunks: about.length,
			figures: figures.slice(0, 12),
		};
	}

	if (proposed === "best") {
		const ok = chunks.length >= MIN_BEST_CHUNKS;
		return {
			proposed,
			assigned: ok ? "best" : "answer",
			reason: ok ? `${chunks.length} knowledge chunks cover the compared options` : `a best post needs ${MIN_BEST_CHUNKS} knowledge chunks about the options; the knowledge has ${chunks.length}`,
			relevantChunks: chunks.length,
		};
	}

	const sides = comparedSides(question);
	if (sides.length < 2) {
		const ok = chunks.length >= MIN_BEST_CHUNKS;
		return {
			proposed,
			assigned: ok ? "compare" : "answer",
			reason: ok ? `${chunks.length} knowledge chunks cover the comparison` : `a compare post needs knowledge about the compared things; ${chunks.length} relevant chunks`,
			relevantChunks: chunks.length,
		};
	}
	const covered: { side: string; chunks: number }[] = [];
	for (const side of sides) {
		const found = [...chunks, ...(await retrieve(side))].filter((c, i, all) => all.findIndex((x) => x.id === c.id) === i && isRelevant(side, c.text));
		covered.push({ side, chunks: found.length });
	}
	const missing = covered.filter((c) => c.chunks === 0).map((c) => c.side);
	return {
		proposed,
		assigned: missing.length ? "answer" : "compare",
		reason: missing.length ? `no knowledge about ${missing.map((m) => JSON.stringify(m)).join(" and ")}, so it cannot be compared fairly` : "the knowledge covers each compared side",
		relevantChunks: chunks.length,
		sides: covered,
	};
}
