import { and, desc, eq } from "drizzle-orm";
import { NotFoundError } from "../../errors.ts";
import type { Executor } from "../client.ts";
import { checks, citations, kbChunks, keywords, metrics } from "../schema.ts";
import { iso } from "./common.ts";

/**
 * Minimal repositories for the tables later milestones own (knowledge,
 * research, checks, measurement). Owners extend these; every method keeps the
 * `site_id` condition.
 */

export type KnowledgeSource = "human" | "code" | "crawl" | "agent";

export function kbChunksRepo(ex: Executor, siteId: string) {
	return {
		async create(c: { source: KnowledgeSource; text: string; sourceRef?: string | null; evidential?: boolean }) {
			const [row] = await ex
				.insert(kbChunks)
				.values({ siteId, source: c.source, text: c.text, sourceRef: c.sourceRef ?? null, evidential: c.evidential ?? c.source !== "agent" })
				.returning();
			return { ...row!, createdAt: iso(row!.createdAt), updatedAt: iso(row!.updatedAt) };
		},
		async list(opts: { source?: KnowledgeSource; limit?: number } = {}) {
			const conds = [eq(kbChunks.siteId, siteId)];
			if (opts.source) conds.push(eq(kbChunks.source, opts.source));
			const rows = await ex
				.select()
				.from(kbChunks)
				.where(and(...conds))
				.orderBy(desc(kbChunks.createdAt))
				.limit(opts.limit ?? 100);
			return rows.map((r) => ({ ...r, createdAt: iso(r.createdAt), updatedAt: iso(r.updatedAt) }));
		},
	};
}

export type KeywordStatus = "candidate" | "approved" | "rejected" | "used";

export function keywordsRepo(ex: Executor, siteId: string) {
	const mine = (id: string) => and(eq(keywords.siteId, siteId), eq(keywords.id, id));
	return {
		async create(k: { query: string; intent?: string; volume?: number; difficulty?: number; aiGap?: number; template?: string; metrics?: Record<string, unknown> }) {
			const [row] = await ex
				.insert(keywords)
				.values({ siteId, ...k, metrics: k.metrics ?? {} })
				.returning();
			return row!;
		},
		async get(id: string) {
			const [row] = await ex.select().from(keywords).where(mine(id));
			if (!row) throw new NotFoundError("keyword");
			return row;
		},
		async list(opts: { status?: KeywordStatus; limit?: number } = {}) {
			const conds = [eq(keywords.siteId, siteId)];
			if (opts.status) conds.push(eq(keywords.status, opts.status));
			return ex
				.select()
				.from(keywords)
				.where(and(...conds))
				.orderBy(desc(keywords.createdAt))
				.limit(opts.limit ?? 100);
		},
		async setStatus(id: string, status: KeywordStatus) {
			const [row] = await ex.update(keywords).set({ status, updatedAt: new Date() }).where(mine(id)).returning();
			if (!row) throw new NotFoundError("keyword");
			return row;
		},
	};
}

export type Gate = "facts" | "rules" | "original" | "structure" | "review";

export function checksRepo(ex: Executor, siteId: string) {
	return {
		async record(c: { postId: string; gate: Gate; pass: boolean; reasons: unknown[]; runId?: string | null }) {
			const [row] = await ex
				.insert(checks)
				.values({ siteId, postId: c.postId, gate: c.gate, pass: c.pass, reasons: c.reasons, runId: c.runId ?? null })
				.returning();
			return row!;
		},
		async listForPost(postId: string) {
			return ex
				.select()
				.from(checks)
				.where(and(eq(checks.siteId, siteId), eq(checks.postId, postId)))
				.orderBy(desc(checks.createdAt));
		},
	};
}

export function metricsRepo(ex: Executor, siteId: string) {
	return {
		async upsertDay(m: { postId: string; day: string; impressions: number; clicks: number; position?: number | null; ctr?: number | null }) {
			await ex
				.insert(metrics)
				.values({ siteId, ...m })
				.onConflictDoUpdate({
					target: [metrics.siteId, metrics.postId, metrics.day],
					set: { impressions: m.impressions, clicks: m.clicks, position: m.position ?? null, ctr: m.ctr ?? null },
				});
		},
		async listForPost(postId: string) {
			return ex
				.select()
				.from(metrics)
				.where(and(eq(metrics.siteId, siteId), eq(metrics.postId, postId)))
				.orderBy(desc(metrics.day));
		},
	};
}

export function citationsRepo(ex: Executor, siteId: string) {
	return {
		async record(c: { engine: string; prompt: string; mentioned: boolean; citedUrl?: string | null; runId?: string | null; observedAt: Date }) {
			const [row] = await ex
				.insert(citations)
				.values({ siteId, ...c })
				.returning();
			return row!;
		},
		async list(opts: { limit?: number } = {}) {
			return ex
				.select()
				.from(citations)
				.where(eq(citations.siteId, siteId))
				.orderBy(desc(citations.observedAt))
				.limit(opts.limit ?? 100);
		},
	};
}
