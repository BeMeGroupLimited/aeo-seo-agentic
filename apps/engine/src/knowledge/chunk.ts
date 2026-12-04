import type { Block } from "./html.ts";

/**
 * Heading-aware chunking. Sections (a heading and the text under it) are
 * packed into chunks of about MIN..MAX tokens; a section never splits unless
 * it is longer than MAX on its own, and then it splits at paragraph and then
 * sentence boundaries. Each chunk starts with the page title and the heading
 * path of its first section, so it reads on its own.
 */
export const CHUNK_MIN_TOKENS = 300;
export const CHUNK_MAX_TOKENS = 500;

/** Rough token count for English prose (about 0.75 words per token). */
export function estimateTokens(text: string): number {
	const words = text.trim().split(/\s+/).filter(Boolean).length;
	return Math.ceil(words * 1.33);
}

export interface Chunk {
	text: string;
	/** Heading path of the chunk's first section, e.g. ["Pricing", "Pro plan"]. */
	headings: string[];
	tokens: number;
}

interface Section {
	path: string[];
	heading: string | null;
	level: number;
	paragraphs: string[];
}

function sections(blocks: Block[]): Section[] {
	const out: Section[] = [];
	const stack: { level: number; text: string }[] = [];
	let cur: Section = { path: [], heading: null, level: 0, paragraphs: [] };
	for (const b of blocks) {
		if (b.kind === "heading") {
			if (cur.heading || cur.paragraphs.length) out.push(cur);
			while (stack.length && stack[stack.length - 1]!.level >= b.level) stack.pop();
			stack.push({ level: b.level, text: b.text });
			cur = { path: stack.map((s) => s.text), heading: b.text, level: b.level, paragraphs: [] };
		} else {
			cur.paragraphs.push(b.text);
		}
	}
	if (cur.heading || cur.paragraphs.length) out.push(cur);
	return out;
}

/** Split text longer than `max` tokens at sentence boundaries (words as a last resort). */
function splitLong(text: string, max: number): string[] {
	if (estimateTokens(text) <= max) return [text];
	const sentences = text.match(/[^.!?]+(?:[.!?]+["')\]]*\s*|$)/g)?.map((s) => s.trim()).filter(Boolean) ?? [text];
	const out: string[] = [];
	let buf = "";
	for (const s of sentences) {
		if (estimateTokens(s) > max) {
			if (buf) out.push(buf), (buf = "");
			const words = s.split(/\s+/);
			const per = Math.floor(max / 1.33);
			for (let i = 0; i < words.length; i += per) out.push(words.slice(i, i + per).join(" "));
			continue;
		}
		const next = buf ? `${buf} ${s}` : s;
		if (estimateTokens(next) > max) {
			out.push(buf);
			buf = s;
		} else buf = next;
	}
	if (buf) out.push(buf);
	return out;
}

export function chunkBlocks(blocks: Block[], opts: { title?: string; min?: number; max?: number } = {}): Chunk[] {
	const min = opts.min ?? CHUNK_MIN_TOKENS;
	const max = opts.max ?? CHUNK_MAX_TOKENS;
	const title = opts.title?.trim() ?? "";
	const chunks: Chunk[] = [];
	let lines: string[] = [];
	let headings: string[] | null = null;
	let tokens = 0;

	const emit = () => {
		if (!lines.length) return;
		const context = [title, ...(headings ?? [])].filter(Boolean);
		// Repeat the page title only when the first heading is not the title itself.
		const dedup = context.filter((c, i) => context.indexOf(c) === i);
		const header = dedup.length ? `${dedup.join(" › ")}\n\n` : "";
		const text = header + lines.join("\n");
		chunks.push({ text, headings: headings ?? [], tokens: estimateTokens(text) });
		lines = [];
		headings = null;
		tokens = 0;
	};
	const add = (line: string, path: string[]) => {
		const t = estimateTokens(line);
		if (tokens > 0 && tokens + t > max) emit();
		if (headings === null) headings = path;
		lines.push(line);
		tokens += t;
	};

	for (const s of sections(blocks)) {
		const sectionTokens = s.paragraphs.reduce((n, p) => n + estimateTokens(p), s.heading ? estimateTokens(s.heading) : 0);
		// Start a new chunk at a section boundary once the current one is big enough,
		// or when this whole section would not fit.
		if (tokens >= min || (tokens > 0 && tokens + sectionTokens > max)) emit();
		if (lines.length === 0) headings = null;
		// The heading line is kept unless it is already in the chunk's header path.
		if (s.heading && lines.length > 0) add(`## ${s.heading}`, s.path);
		for (const p of s.paragraphs) for (const piece of splitLong(p, max)) add(piece, s.path);
		if (s.heading && s.paragraphs.length === 0 && headings === null) headings = s.path;
	}
	emit();

	// A tiny tail reads badly alone: fold it into the previous chunk when that stays near MAX.
	if (chunks.length >= 2) {
		const last = chunks[chunks.length - 1]!;
		const prev = chunks[chunks.length - 2]!;
		if (last.tokens < 40 && prev.tokens + last.tokens <= max * 1.2) {
			const body = last.text.includes("\n\n") ? last.text.slice(last.text.indexOf("\n\n") + 2) : last.text;
			const heading = last.headings.length ? `## ${last.headings[last.headings.length - 1]}\n` : "";
			prev.text = `${prev.text}\n${heading}${body}`;
			prev.tokens = estimateTokens(prev.text);
			chunks.pop();
		}
	}
	return chunks.filter((c) => estimateTokens(c.text) >= 5);
}
