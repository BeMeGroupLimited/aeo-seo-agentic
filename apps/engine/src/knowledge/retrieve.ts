import type { KnowledgeChunk, KnowledgeSource } from "@aeo/contracts";
import type { SiteScope } from "../db/scoped.ts";
import { cosine } from "./embedder.ts";
import { knowledgePorts } from "./ports.ts";

/** Trust order human > code > crawl > agent (spec glossary). */
export const TRUST_RANK: Readonly<Record<KnowledgeSource, number>> = { human: 3, code: 2, crawl: 1, agent: 0 };
/**
 * Added to cosine similarity when ranking, so a more trusted chunk wins over
 * a slightly closer, less trusted one. Small enough that relevance still leads.
 */
export const TRUST_BOOST: Readonly<Record<KnowledgeSource, number>> = { human: 0.06, code: 0.04, crawl: 0.02, agent: 0 };

export interface RetrievedChunk extends KnowledgeChunk {
	/** Cosine similarity to the query. */
	similarity: number;
	/** Ranking score: similarity plus the trust boost. */
	score: number;
}

export interface RetrieveOptions {
	/** Number of chunks to return (default 8, max 50). */
	k?: number;
	/** Evidence only: agent learnings are never returned (facts gate, writer claims). */
	evidenceOnly?: boolean;
	/** Restrict to these sources. */
	sources?: KnowledgeSource[];
	/** Drop chunks below this cosine similarity (default none). */
	minSimilarity?: number;
}

/** Embed chunks that have no embedding from the current embedder yet. Returns how many were embedded. */
export async function embedPending(scope: SiteScope, opts: { max?: number } = {}): Promise<number> {
	const { embedder } = knowledgePorts();
	const max = opts.max ?? 5000;
	let done = 0;
	while (done < max) {
		const batch = await scope.kbChunks.listNeedingEmbedding(embedder.id, Math.min(64, max - done));
		if (batch.length === 0) break;
		const vectors = await embedder.embed(
			batch.map((c) => c.text),
			"document",
		);
		for (let i = 0; i < batch.length; i++) await scope.kbChunks.setEmbedding(batch[i]!.id, vectors[i]!, embedder.id);
		done += batch.length;
	}
	return done;
}

/**
 * Chunks most relevant to `query` for this site, best first, with the trust
 * order applied as a boost and tie-breaker. Pending chunks are embedded first,
 * so a note added a moment ago is already retrievable.
 */
export async function retrieve(scope: SiteScope, query: string, opts: RetrieveOptions = {}): Promise<RetrievedChunk[]> {
	const k = Math.max(1, Math.min(opts.k ?? 8, 50));
	await embedPending(scope);
	const { embedder } = knowledgePorts();
	const [q] = await embedder.embed([query], "query");
	// Over-fetch so a trusted chunk just outside the top k by similarity can still rank in.
	const candidates = await scope.kbChunks.nearest(q!, { limit: Math.max(k * 4, 40), model: embedder.id, evidenceOnly: opts.evidenceOnly, sources: opts.sources });
	return candidates
		.filter((c) => opts.minSimilarity === undefined || c.similarity >= opts.minSimilarity)
		.map((c) => ({ ...c, score: c.similarity + TRUST_BOOST[c.source] }))
		.sort((a, b) => b.score - a.score || TRUST_RANK[b.source] - TRUST_RANK[a.source] || a.id.localeCompare(b.id))
		.slice(0, k);
}

/** Embed texts with the site's embedder (unit vectors). */
export async function embed(texts: string[], kind: "query" | "document" = "document"): Promise<number[][]> {
	return knowledgePorts().embedder.embed(texts, kind);
}

/**
 * Cosine similarity of `text` against each of `against` (same order), e.g. a
 * draft against existing posts for the originality gate. The scope keeps the
 * call site-bound for a future per-site embedder.
 */
export async function similarity(_scope: SiteScope, text: string, against: string[]): Promise<number[]> {
	if (against.length === 0) return [];
	const [v, ...others] = await embed([text, ...against], "document");
	return others.map((o) => cosine(v!, o));
}
