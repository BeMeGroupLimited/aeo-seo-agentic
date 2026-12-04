import type { Keyword, KeywordIntent, KeywordSource, KeywordStatus, KeywordTemplate, ScoreBreakdown } from "@aeo/contracts";
import { and, asc, desc, eq, sql } from "drizzle-orm";
import { ConflictError, NotFoundError } from "../../errors.ts";
import type { Executor } from "../client.ts";
import { keywords } from "../schema.ts";
import { iso, isoOrNull } from "./common.ts";

type Row = typeof keywords.$inferSelect;

function toKeyword(r: Row): Keyword {
	const breakdown = r.scoreBreakdown as Record<string, unknown> | null;
	return {
		id: r.id,
		siteId: r.siteId,
		question: r.query,
		intent: (r.intent as KeywordIntent | null) ?? null,
		template: (r.template as KeywordTemplate | null) ?? null,
		volume: r.volume,
		difficulty: r.difficulty,
		aiGap: r.aiGap,
		score: r.score,
		scoreBreakdown: breakdown && Object.keys(breakdown).length > 0 ? (breakdown as unknown as ScoreBreakdown) : null,
		sources: (r.sources ?? []) as KeywordSource[],
		status: r.status as KeywordStatus,
		notes: r.notes,
		runId: r.runId,
		approvedAt: isoOrNull(r.approvedAt),
		takenAt: isoOrNull(r.takenAt),
		createdAt: iso(r.createdAt),
		updatedAt: iso(r.updatedAt),
	};
}

export interface NewKeyword {
	question: string;
	intent: KeywordIntent | null;
	template: KeywordTemplate | null;
	aiGap: number;
	score: number;
	scoreBreakdown: ScoreBreakdown;
	sources: KeywordSource[];
	runId: string | null;
	/** Always null in the MVP: no paid SEO data. */
	volume?: number | null;
	difficulty?: number | null;
}

/** Backlog order: approval time first, then the higher score, then age. */
const backlogOrder = () => [asc(keywords.approvedAt), sql`${keywords.score} desc nulls last`, asc(keywords.createdAt)] as const;

const isUniqueViolation = (e: unknown) => {
	for (let err: unknown = e; err; err = (err as { cause?: unknown }).cause) {
		if ((err as { code?: string }).code === "23505") return true;
	}
	return false;
};

/**
 * Keywords: candidates found by research, the operator's decisions and the
 * backlog the writer consumes. Every method keeps the `site_id` condition.
 * Status moves new → approved → used; rejected is remembered (never proposed
 * again). `used` is final.
 */
export function keywordsRepo(ex: Executor, siteId: string) {
	const mine = (id: string) => and(eq(keywords.siteId, siteId), eq(keywords.id, id));

	async function lock(tx: Executor, id: string): Promise<Row> {
		const [row] = await tx.select().from(keywords).where(mine(id)).for("update");
		if (!row) throw new NotFoundError("keyword");
		return row;
	}

	return {
		/** Insert a research batch. A question that already exists (case-insensitive) is skipped. Returns what was inserted, in the order given. */
		async insertBatch(items: NewKeyword[]): Promise<Keyword[]> {
			if (items.length === 0) return [];
			const rows = await ex
				.insert(keywords)
				.values(
					items.map((k) => ({
						siteId,
						query: k.question,
						intent: k.intent,
						template: k.template,
						volume: k.volume ?? null,
						difficulty: k.difficulty ?? null,
						aiGap: k.aiGap,
						score: k.score,
						scoreBreakdown: k.scoreBreakdown,
						sources: k.sources,
						status: "new",
						runId: k.runId,
					})),
				)
				.onConflictDoNothing()
				.returning();
			const byQuery = new Map(rows.map((r) => [r.query.toLowerCase(), r]));
			return items.flatMap((k) => {
				const r = byQuery.get(k.question.toLowerCase());
				return r ? [toKeyword(r)] : [];
			});
		},

		/** A single keyword (e.g. for the operator tool or a manual add). Not used by research. */
		async create(k: { question: string; template?: KeywordTemplate | null; intent?: KeywordIntent | null; status?: KeywordStatus; notes?: string | null }): Promise<Keyword> {
			try {
				const [row] = await ex
					.insert(keywords)
					.values({ siteId, query: k.question, template: k.template ?? null, intent: k.intent ?? null, status: k.status ?? "new", notes: k.notes ?? null })
					.returning();
				return toKeyword(row!);
			} catch (e) {
				if (isUniqueViolation(e)) throw new ConflictError("that question already exists for this site");
				throw e;
			}
		},

		async get(id: string): Promise<Keyword> {
			const [row] = await ex.select().from(keywords).where(mine(id));
			if (!row) throw new NotFoundError("keyword");
			return toKeyword(row);
		},

		/** Ranked: `approved` in backlog order, everything else by score (best first). */
		async list(opts: { status?: KeywordStatus; runId?: string; limit?: number; offset?: number } = {}): Promise<Keyword[]> {
			const conds = [eq(keywords.siteId, siteId)];
			if (opts.status) conds.push(eq(keywords.status, opts.status));
			if (opts.runId) conds.push(eq(keywords.runId, opts.runId));
			const order =
				opts.status === "approved"
					? backlogOrder()
					: opts.status === "rejected" || opts.status === "used"
						? ([desc(keywords.updatedAt)] as const)
						: ([sql`${keywords.score} desc nulls last`, desc(keywords.createdAt)] as const);
			const rows = await ex
				.select()
				.from(keywords)
				.where(and(...conds))
				.orderBy(...order)
				.limit(opts.limit ?? 50)
				.offset(opts.offset ?? 0);
			return rows.map(toKeyword);
		},

		async counts(): Promise<Record<KeywordStatus, number>> {
			const rows = await ex
				.select({ status: keywords.status, n: sql<number>`count(*)::int` })
				.from(keywords)
				.where(eq(keywords.siteId, siteId))
				.groupBy(keywords.status);
			const out: Record<KeywordStatus, number> = { new: 0, approved: 0, rejected: 0, used: 0 };
			for (const r of rows) if (r.status in out) out[r.status as KeywordStatus] = r.n;
			return out;
		},

		/** Every question the site already has, whatever its status (research dedupes against this, rejected ones included). */
		async allQuestions(): Promise<{ id: string; question: string; status: KeywordStatus }[]> {
			const rows = await ex.select({ id: keywords.id, question: keywords.query, status: keywords.status }).from(keywords).where(eq(keywords.siteId, siteId));
			return rows.map((r) => ({ ...r, status: r.status as KeywordStatus }));
		},

		/** Edit question, template and notes. A used keyword cannot be edited. */
		async edit(id: string, patch: { question?: string; template?: KeywordTemplate; notes?: string | null }, now: Date): Promise<Keyword> {
			try {
				return await ex.transaction(async (tx) => {
					const current = await lock(tx, id);
					if (current.status === "used") throw new ConflictError("this keyword was already taken by the writer; it can no longer be edited");
					const [row] = await tx
						.update(keywords)
						.set({
							...(patch.question !== undefined ? { query: patch.question } : {}),
							...(patch.template !== undefined ? { template: patch.template } : {}),
							...(patch.notes !== undefined ? { notes: patch.notes } : {}),
							updatedAt: now,
						})
						.where(mine(id))
						.returning();
					return toKeyword(row!);
				});
			} catch (e) {
				if (isUniqueViolation(e)) throw new ConflictError("another keyword on this site already has that question");
				throw e;
			}
		},

		/** new/rejected → approved. Approving an approved keyword changes nothing (its place in the backlog stays). */
		async approve(id: string, now: Date): Promise<Keyword> {
			return ex.transaction(async (tx) => {
				const current = await lock(tx, id);
				if (current.status === "used") throw new ConflictError("this keyword was already taken by the writer");
				if (current.status === "approved") return toKeyword(current);
				const [row] = await tx.update(keywords).set({ status: "approved", approvedAt: now, updatedAt: now }).where(mine(id)).returning();
				return toKeyword(row!);
			});
		},

		/** new/approved → rejected (remembered forever). Rejecting a rejected keyword changes nothing. */
		async reject(id: string, now: Date): Promise<Keyword> {
			return ex.transaction(async (tx) => {
				const current = await lock(tx, id);
				if (current.status === "used") throw new ConflictError("this keyword was already taken by the writer");
				if (current.status === "rejected") return toKeyword(current);
				const [row] = await tx.update(keywords).set({ status: "rejected", approvedAt: null, updatedAt: now }).where(mine(id)).returning();
				return toKeyword(row!);
			});
		},

		/** approved/rejected → new (the operator's undo). Reopening a new keyword changes nothing. */
		async reopen(id: string, now: Date): Promise<Keyword> {
			return ex.transaction(async (tx) => {
				const current = await lock(tx, id);
				if (current.status === "used") throw new ConflictError("this keyword was already taken by the writer");
				if (current.status === "new") return toKeyword(current);
				const [row] = await tx.update(keywords).set({ status: "new", approvedAt: null, updatedAt: now }).where(mine(id)).returning();
				return toKeyword(row!);
			});
		},

		async backlog(limit = 200): Promise<Keyword[]> {
			const rows = await ex
				.select()
				.from(keywords)
				.where(and(eq(keywords.siteId, siteId), eq(keywords.status, "approved")))
				.orderBy(...backlogOrder())
				.limit(limit);
			return rows.map(toKeyword);
		},

		/**
		 * The writer's pick. Idempotent per `takenBy` (the writer run's key): the same
		 * key gets the same keyword back, a new key gets the next one. Concurrent
		 * callers never get the same keyword (row lock with skip locked). Null when
		 * the backlog is empty.
		 */
		async takeNext(takenBy: string, now: Date): Promise<{ keyword: Keyword; fresh: boolean } | null> {
			return ex.transaction(async (tx) => {
				const [already] = await tx.select().from(keywords).where(and(eq(keywords.siteId, siteId), eq(keywords.takenBy, takenBy)));
				if (already) return { keyword: toKeyword(already), fresh: false };
				const [next] = await tx
					.select()
					.from(keywords)
					.where(and(eq(keywords.siteId, siteId), eq(keywords.status, "approved")))
					.orderBy(...backlogOrder())
					.limit(1)
					.for("update", { skipLocked: true });
				if (!next) return null;
				const [row] = await tx.update(keywords).set({ status: "used", takenAt: now, takenBy, updatedAt: now }).where(mine(next.id)).returning();
				return { keyword: toKeyword(row!), fresh: true };
			});
		},

		/** Take a specific approved keyword off the backlog (the writer wrote it by id). No-op unless approved. */
		async markTaken(id: string, takenBy: string, now: Date): Promise<Keyword> {
			return ex.transaction(async (tx) => {
				const current = await lock(tx, id);
				if (current.status !== "approved") return toKeyword(current);
				const [row] = await tx.update(keywords).set({ status: "used", takenAt: now, takenBy, updatedAt: now }).where(mine(id)).returning();
				return toKeyword(row!);
			});
		},

		/** Put a taken keyword back (the writer failed before it produced anything). It keeps its place in the backlog. */
		async release(id: string, now: Date): Promise<Keyword> {
			return ex.transaction(async (tx) => {
				const current = await lock(tx, id);
				if (current.status !== "used") return toKeyword(current);
				const [row] = await tx.update(keywords).set({ status: "approved", takenAt: null, takenBy: null, updatedAt: now }).where(mine(id)).returning();
				return toKeyword(row!);
			});
		},
	};
}
