/**
 * Narrow ports the writing, checks, publishing and linking modules depend on.
 * The defaults here are simple stand-ins so these modules work before the
 * Knowledge and Research modules are merged; the lead wires the real ones
 * (knowledge `retrieve` + embeddings, research `nextFromBacklog`) at merge by
 * changing `defaultContentPorts` only.
 */
import type { DraftTemplate } from "@aeo/contracts";
import { DRAFT_TEMPLATES } from "@aeo/contracts";
import { nextFromBacklog } from "../approval/index.ts";
import { knowledgePorts, retrieve, similarity } from "../knowledge/index.ts";
import type { SiteScope } from "../db/scoped.ts";

export type ChunkSource = "human" | "code" | "crawl" | "agent";

export interface EvidenceChunk {
	id: string;
	source: ChunkSource;
	text: string;
	sourceRef: string | null;
	/** False for agent learnings: never evidence for a claim. */
	evidential: boolean;
}

export interface Evidence {
	/** The best chunks for a query, trust order applied. `evidenceOnly` drops non-evidential (agent) chunks. */
	retrieve(scope: SiteScope, query: string, opts: { k: number; evidenceOnly: boolean }): Promise<EvidenceChunk[]>;
	/** Chunks by id, only those of this site (unknown ids are left out). */
	byIds(scope: SiteScope, ids: readonly string[]): Promise<EvidenceChunk[]>;
}

export interface BacklogItem {
	keywordId: string;
	query: string;
	template: DraftTemplate;
}

export interface Backlog {
	/**
	 * The next approved keyword to write, or null when the backlog is empty.
	 * Taking it marks it used; the same `takenBy` gets the same keyword back.
	 */
	next(scope: SiteScope, who: { takenBy: string; actor: string; runId: string | null }): Promise<BacklogItem | null>;
	/** Mark a keyword as written so it is not taken again. */
	markUsed(scope: SiteScope, keywordId: string): Promise<void>;
}

/**
 * How alike two posts are (originality gate, linking). The production port is
 * embedding cosine of the whole post text; the originality gate uses it only
 * to find possible duplicates and asks a model about intent in the grey band,
 * because same-niche neighbours score as high as reworded duplicates
 * (docs/originality.md).
 */
export interface Similarity {
	/** Similarity (0..1) of `text` to each candidate, highest first. */
	rank(scope: SiteScope, text: string, candidates: readonly { id: string; text: string }[]): Promise<{ id: string; similarity: number }[]>;
}

export interface ContentPorts {
	evidence: Evidence;
	backlog: Backlog;
	similarity: Similarity;
}

// --- defaults

const TRUST: Record<ChunkSource, number> = { human: 4, code: 3, crawl: 2, agent: 1 };
const STOP = new Set("a an and are as at be by for from how in is it of on or that the this to what when where which who why with your you does do can".split(" "));

export function tokens(text: string): string[] {
	return text
		.toLowerCase()
		.normalize("NFKD")
		.replace(/[^a-z0-9\s]/g, " ")
		.split(/\s+/)
		.filter((t) => t.length > 1 && !STOP.has(t));
}

type ChunkRow = Awaited<ReturnType<SiteScope["kbChunks"]["list"]>>[number];
const toChunk = (r: ChunkRow): EvidenceChunk => ({
	id: r.id,
	source: r.source as ChunkSource,
	text: r.text,
	sourceRef: r.sourceRef,
	evidential: r.evidential && r.source !== "agent",
});

/**
 * Default Evidence: plain text match over `kb_chunks` (token overlap), ties
 * broken by trust order. Replace with knowledge `retrieve` (embeddings).
 */
export const textMatchEvidence: Evidence = {
	async retrieve(scope, query, opts) {
		const rows = (await scope.kbChunks.list({ limit: 2000 })).map(toChunk).filter((c) => !opts.evidenceOnly || c.evidential);
		const q = new Set(tokens(query));
		return rows
			.map((c) => {
				const t = tokens(c.text);
				const hits = t.filter((x) => q.has(x)).length;
				return { c, score: hits / Math.sqrt(t.length + 1) };
			})
			.sort((a, b) => b.score - a.score || TRUST[b.c.source] - TRUST[a.c.source])
			.slice(0, opts.k)
			.map((x) => x.c);
	},
	async byIds(scope, ids) {
		if (ids.length === 0) return [];
		const want = new Set(ids);
		return (await scope.kbChunks.list({ limit: 2000 })).filter((r) => want.has(r.id)).map(toChunk);
	},
};

/** Default Backlog: the approval module's backlog (approval order, then score). */
export const approvalBacklog: Backlog = {
	async next(scope, who) {
		const kw = await nextFromBacklog(scope, { takenBy: who.takenBy, actor: who.actor, runId: who.runId });
		if (!kw) return null;
		const template = (DRAFT_TEMPLATES as readonly string[]).includes(kw.template ?? "") ? (kw.template as DraftTemplate) : "answer";
		return { keywordId: kw.id, query: kw.question, template };
	},
	// nextFromBacklog already marks the keyword used when it is taken; a keyword
	// written by id (write with keywordId) leaves the backlog here.
	async markUsed(scope, keywordId) {
		await scope.keywords.markTaken(keywordId, `write-by-id-${keywordId}`, new Date());
	},
};

function shingles(text: string, n = 3): Set<string> {
	const t = tokens(text);
	const out = new Set<string>();
	if (t.length < n) {
		if (t.length) out.add(t.join(" "));
		return out;
	}
	for (let i = 0; i + n <= t.length; i++) out.add(t.slice(i, i + n).join(" "));
	return out;
}

export function jaccard(a: string, b: string): number {
	const A = shingles(a);
	const B = shingles(b);
	if (A.size === 0 || B.size === 0) return 0;
	let inter = 0;
	for (const s of A) if (B.has(s)) inter++;
	return inter / (A.size + B.size - inter);
}

/**
 * Default Similarity: Jaccard over word 3-shingles. A stand-in, TO BE
 * REPLACED by embedding cosine similarity once the embeddings provider is
 * chosen (spec "Further Notes"). Near-copies score close to 1; related posts
 * on the same topic score well below the 0.88 default threshold.
 */
export const shingleSimilarity: Similarity = {
	async rank(_scope, text, candidates) {
		return candidates.map((c) => ({ id: c.id, similarity: jaccard(text, c.text) })).sort((a, b) => b.similarity - a.similarity);
	},
};

/** Evidence from the knowledge module: embedding retrieval with the trust order; agent learnings never count. */
export const knowledgeEvidence: Evidence = {
	async retrieve(scope, query, opts) {
		const rows = await retrieve(scope, query, { k: opts.k, evidenceOnly: opts.evidenceOnly });
		return rows.map((r) => ({ id: r.id, source: r.source as ChunkSource, text: r.text, sourceRef: r.sourceRef ?? null, evidential: r.evidential }));
	},
	byIds: textMatchEvidence.byIds,
};

/**
 * Post similarity by embedding cosine of the whole post text (knowledge
 * module; bge-small reads the first 512 tokens: title, description, answer and
 * the opening sections). On BeMe's real posts this separated duplicates from
 * neighbours better than intent-only text, question or answer cosine, their
 * max, or shingle Jaccard (docs/originality.md). The hash embedder used under
 * tests is not semantic, so with it this falls back to word-shingle Jaccard.
 */
export const embeddingSimilarity: Similarity = {
	async rank(scope, text, candidates) {
		if (knowledgePorts().embedder.id.startsWith("hash")) return shingleSimilarity.rank(scope, text, candidates);
		const sims = await similarity(scope, text, candidates.map((c) => c.text));
		return candidates.map((c, i) => ({ id: c.id, similarity: sims[i] ?? 0 })).sort((a, b) => b.similarity - a.similarity);
	},
};

export const defaultContentPorts: ContentPorts = {
	evidence: knowledgeEvidence,
	backlog: approvalBacklog,
	similarity: embeddingSimilarity,
};
