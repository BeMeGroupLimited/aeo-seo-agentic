/**
 * Cheap text matching for research: normalising questions, near-duplicate
 * detection by token overlap, and forbidden-topic checks. No model calls.
 */

const STOP_WORDS = new Set(
	(
		"a an the and or of to in on for with by at from as is are was were be been being do does did can could should would will may might " +
		"i me my we our you your they their it its this that these those there here what whats which who whom whose when where why how " +
		"vs versus about into than then so if not no yes any some many much more most best top good"
	).split(" "),
);

/** Lowercase, drop accents and punctuation, collapse spaces. Two questions with the same normal form are the same question. */
export function normalizeQuestion(text: string): string {
	return text
		.normalize("NFKD")
		.replace(/\p{M}+/gu, "")
		.toLowerCase()
		.replace(/[^\p{L}\p{N}]+/gu, " ")
		.trim()
		.replace(/\s+/g, " ");
}

function stem(word: string): string {
	if (word.length > 5 && word.endsWith("ing")) return word.slice(0, -3);
	if (word.length > 4 && word.endsWith("ies")) return `${word.slice(0, -3)}y`;
	if (word.length > 4 && word.endsWith("es")) return word.slice(0, -2);
	if (word.length > 3 && word.endsWith("s") && !word.endsWith("ss")) return word.slice(0, -1);
	return word;
}

/** The words that carry the topic: no stop words, lightly stemmed. */
export function contentTokens(text: string): Set<string> {
	const words = normalizeQuestion(text).split(" ").filter(Boolean);
	const kept = words.filter((w) => !STOP_WORDS.has(w));
	return new Set((kept.length > 0 ? kept : words).map(stem));
}

/** 0-1 overlap of two questions' topics. 1 means the same topic. */
export function similarity(a: string, b: string): number {
	const ta = contentTokens(a);
	const tb = contentTokens(b);
	if (ta.size === 0 || tb.size === 0) return 0;
	let overlap = 0;
	for (const t of ta) if (tb.has(t)) overlap++;
	const small = Math.min(ta.size, tb.size);
	const large = Math.max(ta.size, tb.size);
	const jaccard = overlap / (ta.size + tb.size - overlap);
	// One question is the other plus a word or two ("best X" / "best X tools"): still the same topic.
	const contained = small >= 3 && large <= small + 2 ? (overlap / small) * 0.9 : 0;
	return Math.max(jaccard, contained);
}

/** At or above this, two questions are treated as the same question. */
export const NEAR_DUPLICATE = 0.7;

export function isNearDuplicate(a: string, b: string): boolean {
	return normalizeQuestion(a) === normalizeQuestion(b) || similarity(a, b) >= NEAR_DUPLICATE;
}

/** The first forbidden topic the text touches (every word of the topic appears in it), or null. */
export function forbiddenTopicIn(text: string, topics: readonly string[]): string | null {
	const words = contentTokens(text);
	const normalized = ` ${normalizeQuestion(text)} `;
	for (const topic of topics) {
		const phrase = normalizeQuestion(topic);
		if (!phrase) continue;
		if (normalized.includes(` ${phrase} `)) return topic;
		const tokens = contentTokens(topic);
		if (tokens.size > 0 && [...tokens].every((t) => words.has(t))) return topic;
	}
	return null;
}

/** The registrable-ish host of a URL (lowercase, no `www.`), or null for anything that is not http(s). */
export function hostOf(url: string): string | null {
	try {
		const u = new URL(url);
		if (u.protocol !== "http:" && u.protocol !== "https:") return null;
		return u.hostname.toLowerCase().replace(/^www\./, "");
	} catch {
		return null;
	}
}

export function isOwnHost(host: string, siteDomain: string): boolean {
	const own = siteDomain.toLowerCase().replace(/^www\./, "");
	return host === own || host.endsWith(`.${own}`);
}

/** Strip control characters and cap the length of text that came from the web. */
export function cleanText(text: string, max: number): string {
	return text.replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
}
