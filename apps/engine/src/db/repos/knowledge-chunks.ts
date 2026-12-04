import type { BrandPack, BrandPackContent, KnowledgeChunk, KnowledgeSource } from "@aeo/contracts";
import { and, asc, count, desc, eq, ilike, isNotNull, isNull, ne, or, sql, type SQL } from "drizzle-orm";
import { NotFoundError } from "../../errors.ts";
import type { Executor } from "../client.ts";
import { brandPacks, kbChunks } from "../schema.ts";
import { iso, isoOrNull } from "./common.ts";

export type { KnowledgeSource };

type ChunkRow = typeof kbChunks.$inferSelect;

export interface ChunkInput {
	source: KnowledgeSource;
	text: string;
	sourceRef?: string | null;
	evidential?: boolean;
	meta?: Record<string, unknown>;
	fetchedAt?: Date | null;
}

export interface ScoredChunk extends KnowledgeChunk {
	/** Cosine similarity to the query (−1..1). */
	similarity: number;
}

function toChunk(r: Omit<ChunkRow, "embedding"> & { embedded?: boolean; embedding?: unknown }): KnowledgeChunk {
	return {
		id: r.id,
		siteId: r.siteId,
		source: r.source as KnowledgeSource,
		text: r.text,
		sourceRef: r.sourceRef,
		evidential: r.evidential,
		meta: (r.meta ?? {}) as Record<string, unknown>,
		fetchedAt: isoOrNull(r.fetchedAt),
		embedded: r.embedded ?? (r.embedding !== null && r.embedding !== undefined),
		createdAt: iso(r.createdAt),
		updatedAt: iso(r.updatedAt),
	};
}

// Never select the vector itself for listings: 384 floats per row are not needed by callers.
const cols = {
	id: kbChunks.id,
	siteId: kbChunks.siteId,
	source: kbChunks.source,
	text: kbChunks.text,
	sourceRef: kbChunks.sourceRef,
	evidential: kbChunks.evidential,
	meta: kbChunks.meta,
	fetchedAt: kbChunks.fetchedAt,
	embeddingModel: kbChunks.embeddingModel,
	embedded: sql<boolean>`${kbChunks.embedding} is not null`,
	createdAt: kbChunks.createdAt,
	updatedAt: kbChunks.updatedAt,
};

const values = (siteId: string, c: ChunkInput) => ({
	siteId,
	source: c.source,
	text: c.text,
	sourceRef: c.sourceRef ?? null,
	// Agent learnings are never evidence, whatever the caller asks for.
	evidential: c.source === "agent" ? false : (c.evidential ?? true),
	meta: c.meta ?? {},
	fetchedAt: c.fetchedAt ?? null,
});

/** Knowledge chunks of one site. Every method keeps the `site_id` condition. */
export function kbChunksRepo(ex: Executor, siteId: string) {
	const mine = (id: string) => and(eq(kbChunks.siteId, siteId), eq(kbChunks.id, id));
	return {
		async create(c: ChunkInput): Promise<KnowledgeChunk> {
			const [row] = await ex.insert(kbChunks).values(values(siteId, c)).returning();
			return toChunk(row!);
		},
		async get(id: string): Promise<KnowledgeChunk> {
			const [row] = await ex.select(cols).from(kbChunks).where(mine(id));
			if (!row) throw new NotFoundError("knowledge chunk");
			return toChunk(row);
		},
		/**
		 * Replace every chunk of `source` with `sourceRef` (one crawled page) or,
		 * with `sourceRef: undefined`, every chunk of `source` (a full code read).
		 * `sourceRef` may also match a meta tag: `{ metaKey, metaValue }`.
		 */
		async replace(scope: { source: KnowledgeSource; sourceRef?: string; metaKey?: string; metaValue?: string }, chunks: ChunkInput[]): Promise<{ removed: number; added: number }> {
			const run = async (tx: Executor) => {
				const conds: SQL[] = [eq(kbChunks.siteId, siteId), eq(kbChunks.source, scope.source)];
				if (scope.sourceRef !== undefined) conds.push(eq(kbChunks.sourceRef, scope.sourceRef));
				if (scope.metaKey) conds.push(sql`${kbChunks.meta} ->> ${scope.metaKey} = ${scope.metaValue ?? ""}`);
				const removed = await tx.delete(kbChunks).where(and(...conds)).returning({ id: kbChunks.id });
				if (chunks.length) await tx.insert(kbChunks).values(chunks.map((c) => values(siteId, c)));
				return { removed: removed.length, added: chunks.length };
			};
			return ex.transaction((tx) => run(tx));
		},
		async list(opts: { source?: KnowledgeSource; limit?: number } = {}): Promise<KnowledgeChunk[]> {
			return (await this.search(opts)).chunks;
		},
		/** Filter, text search and paginate (admin knowledge view). */
		async search(opts: { source?: KnowledgeSource; q?: string; limit?: number; offset?: number } = {}): Promise<{ chunks: KnowledgeChunk[]; total: number }> {
			const conds: SQL[] = [eq(kbChunks.siteId, siteId)];
			if (opts.source) conds.push(eq(kbChunks.source, opts.source));
			if (opts.q) {
				const pattern = `%${opts.q.replace(/[\\%_]/g, (m) => `\\${m}`)}%`;
				conds.push(or(ilike(kbChunks.text, pattern), ilike(kbChunks.sourceRef, pattern))!);
			}
			const where = and(...conds);
			const rows = await ex
				.select(cols)
				.from(kbChunks)
				.where(where)
				.orderBy(desc(kbChunks.updatedAt), asc(kbChunks.id))
				.limit(opts.limit ?? 100)
				.offset(opts.offset ?? 0);
			const [total] = await ex.select({ n: count() }).from(kbChunks).where(where);
			return { chunks: rows.map(toChunk), total: total?.n ?? 0 };
		},
		/** Chunks of these sources, oldest first (inputs for the brand pack). */
		async listForSources(sources: KnowledgeSource[], limit: number): Promise<KnowledgeChunk[]> {
			const rows = await ex
				.select(cols)
				.from(kbChunks)
				.where(and(eq(kbChunks.siteId, siteId), or(...sources.map((s) => eq(kbChunks.source, s)))))
				.orderBy(asc(kbChunks.createdAt), asc(kbChunks.id))
				.limit(limit);
			return rows.map(toChunk);
		},
		async update(id: string, patch: { text?: string; meta?: Record<string, unknown> }): Promise<KnowledgeChunk> {
			const set: Partial<typeof kbChunks.$inferInsert> = { updatedAt: new Date() };
			if (patch.text !== undefined) {
				set.text = patch.text;
				// The text changed, so the old embedding no longer describes it.
				set.embedding = null;
				set.embeddingModel = null;
			}
			if (patch.meta !== undefined) set.meta = patch.meta;
			const [row] = await ex.update(kbChunks).set(set).where(mine(id)).returning();
			if (!row) throw new NotFoundError("knowledge chunk");
			return toChunk(row);
		},
		async delete(id: string): Promise<boolean> {
			const rows = await ex.delete(kbChunks).where(mine(id)).returning({ id: kbChunks.id });
			return rows.length > 0;
		},
		async countsBySource(): Promise<Record<KnowledgeSource, number>> {
			const rows = await ex.select({ source: kbChunks.source, n: count() }).from(kbChunks).where(eq(kbChunks.siteId, siteId)).groupBy(kbChunks.source);
			const out: Record<KnowledgeSource, number> = { human: 0, code: 0, crawl: 0, agent: 0 };
			for (const r of rows) if (r.source in out) out[r.source as KnowledgeSource] = r.n;
			return out;
		},
		/** Chunks without an embedding from `model` (new, edited, or embedded by another model). */
		async listNeedingEmbedding(model: string, limit: number): Promise<{ id: string; text: string }[]> {
			return ex
				.select({ id: kbChunks.id, text: kbChunks.text })
				.from(kbChunks)
				.where(and(eq(kbChunks.siteId, siteId), or(isNull(kbChunks.embedding), isNull(kbChunks.embeddingModel), ne(kbChunks.embeddingModel, model))))
				.orderBy(asc(kbChunks.createdAt))
				.limit(limit);
		},
		async countNeedingEmbedding(model: string): Promise<number> {
			const [row] = await ex
				.select({ n: count() })
				.from(kbChunks)
				.where(and(eq(kbChunks.siteId, siteId), or(isNull(kbChunks.embedding), isNull(kbChunks.embeddingModel), ne(kbChunks.embeddingModel, model))));
			return row?.n ?? 0;
		},
		async setEmbedding(id: string, embedding: number[], model: string): Promise<void> {
			await ex.update(kbChunks).set({ embedding, embeddingModel: model }).where(mine(id));
		},
		/**
		 * Nearest chunks by cosine similarity. pgvector's iterative index scan
		 * keeps the HNSW index useful under the site filter.
		 */
		async nearest(embedding: number[], opts: { limit: number; model: string; evidenceOnly?: boolean; sources?: KnowledgeSource[] }): Promise<ScoredChunk[]> {
			const vec = `[${embedding.join(",")}]`;
			const distance = sql<number>`${kbChunks.embedding} <=> ${vec}::vector`;
			const conds: SQL[] = [eq(kbChunks.siteId, siteId), isNotNull(kbChunks.embedding), eq(kbChunks.embeddingModel, opts.model)];
			if (opts.evidenceOnly) conds.push(eq(kbChunks.evidential, true), ne(kbChunks.source, "agent"));
			if (opts.sources?.length) conds.push(or(...opts.sources.map((s) => eq(kbChunks.source, s)))!);
			return ex.transaction(async (tx) => {
				await tx.execute(sql`set local hnsw.iterative_scan = relaxed_order`);
				const rows = await tx
					.select({ ...cols, distance })
					.from(kbChunks)
					.where(and(...conds))
					.orderBy(distance)
					.limit(opts.limit);
				return rows
					.map(({ distance: d, ...r }) => ({ ...toChunk(r), similarity: 1 - Number(d) }))
					.sort((a, b) => b.similarity - a.similarity);
			});
		},
	};
}

type BrandPackRow = typeof brandPacks.$inferSelect;
function toBrandPack(r: BrandPackRow): BrandPack {
	return {
		siteId: r.siteId,
		status: r.status as BrandPack["status"],
		content: r.content as BrandPackContent,
		runId: r.runId,
		approvedAt: isoOrNull(r.approvedAt),
		approvedBy: r.approvedBy,
		createdAt: iso(r.createdAt),
		updatedAt: iso(r.updatedAt),
	};
}

/** The site's brand pack (one row per site). */
export function brandPackRepo(ex: Executor, siteId: string) {
	return {
		async get(): Promise<BrandPack | null> {
			const [row] = await ex.select().from(brandPacks).where(eq(brandPacks.siteId, siteId));
			return row ? toBrandPack(row) : null;
		},
		/** Store content as a draft (a new draft or a hand edit); approval is cleared. */
		async putDraft(content: BrandPackContent, runId: string | null, now: Date): Promise<BrandPack> {
			const [row] = await ex
				.insert(brandPacks)
				.values({ siteId, status: "draft", content, runId, createdAt: now, updatedAt: now })
				.onConflictDoUpdate({
					target: brandPacks.siteId,
					set: { status: "draft", content, runId, approvedAt: null, approvedBy: null, updatedAt: now },
				})
				.returning();
			return toBrandPack(row!);
		},
		async approve(actor: string, now: Date): Promise<BrandPack> {
			const [row] = await ex
				.update(brandPacks)
				.set({ status: "approved", approvedAt: now, approvedBy: actor, updatedAt: now })
				.where(eq(brandPacks.siteId, siteId))
				.returning();
			if (!row) throw new NotFoundError("brand pack");
			return toBrandPack(row);
		},
	};
}
