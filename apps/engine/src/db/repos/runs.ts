import type { Run, RunStatus, RunTrigger } from "@aeo/contracts";
import { and, desc, eq, gte, inArray, lt, or, sql } from "drizzle-orm";
import { NotFoundError } from "../../errors.ts";
import type { Executor } from "../client.ts";
import { runs } from "../schema.ts";
import { iso, isoOrNull, microsToUsd } from "./common.ts";

type RunRow = typeof runs.$inferSelect;

export function toRun(row: RunRow): Run {
	return {
		id: row.id,
		siteId: row.siteId,
		job: row.job,
		status: row.status as RunStatus,
		trigger: row.trigger as RunTrigger,
		idempotencyKey: row.idempotencyKey,
		attempts: row.attempts,
		error: row.error,
		errorCode: row.errorCode,
		inputTokens: row.inputTokens,
		outputTokens: row.outputTokens,
		cacheReadTokens: row.cacheReadTokens,
		cacheWriteTokens: row.cacheWriteTokens,
		webSearches: row.webSearches,
		costUsd: microsToUsd(row.costMicros),
		output: row.output ?? null,
		createdAt: iso(row.createdAt),
		startedAt: isoOrNull(row.startedAt),
		finishedAt: isoOrNull(row.finishedAt),
	};
}

export interface UsageDelta {
	inputTokens: number;
	outputTokens: number;
	cacheReadTokens: number;
	cacheWriteTokens: number;
	webSearches: number;
	costMicros: number;
}

export function runsRepo(ex: Executor, siteId: string) {
	const mine = (id: string) => and(eq(runs.siteId, siteId), eq(runs.id, id));
	return {
		/** Insert a queued run, or return the existing one for the same (job, idempotency key). */
		async insertOrGet(input: { job: string; idempotencyKey: string; trigger: RunTrigger; input: unknown; createdAt: Date }): Promise<{ run: Run; created: boolean }> {
			const [row] = await ex
				.insert(runs)
				.values({ siteId, job: input.job, idempotencyKey: input.idempotencyKey, trigger: input.trigger, input: input.input ?? {}, status: "queued", createdAt: input.createdAt })
				.onConflictDoNothing({ target: [runs.siteId, runs.job, runs.idempotencyKey] })
				.returning();
			if (row) return { run: toRun(row), created: true };
			const [existing] = await ex
				.select()
				.from(runs)
				.where(and(eq(runs.siteId, siteId), eq(runs.job, input.job), eq(runs.idempotencyKey, input.idempotencyKey)));
			return { run: toRun(existing!), created: false };
		},

		/**
		 * Atomically take a run for execution. Succeeds for queued, failed and
		 * refused runs, and for running runs that started before `staleBefore`
		 * (a crashed worker). Returns null when another attempt holds it or it
		 * already succeeded.
		 */
		async claim(id: string, now: Date, staleBefore: Date): Promise<Run | null> {
			const [row] = await ex
				.update(runs)
				.set({ status: "running", attempts: sql`${runs.attempts} + 1`, startedAt: now, finishedAt: null, error: null, errorCode: null })
				.where(
					and(
						mine(id),
						or(inArray(runs.status, ["queued", "failed", "refused"]), and(eq(runs.status, "running"), lt(runs.startedAt, staleBefore))),
					),
				)
				.returning();
			return row ? toRun(row) : null;
		},

		async finish(
			id: string,
			result: { status: Extract<RunStatus, "succeeded" | "failed" | "refused">; finishedAt: Date; output?: unknown; error?: string; errorCode?: string; retryable?: boolean },
		): Promise<Run> {
			const [row] = await ex
				.update(runs)
				.set({
					status: result.status,
					finishedAt: result.finishedAt,
					output: result.output ?? null,
					error: result.error ?? null,
					errorCode: result.errorCode ?? null,
					retryable: result.retryable ?? false,
				})
				.where(mine(id))
				.returning();
			if (!row) throw new NotFoundError("run");
			return toRun(row);
		},

		async addUsage(id: string, u: UsageDelta): Promise<void> {
			await ex
				.update(runs)
				.set({
					inputTokens: sql`${runs.inputTokens} + ${u.inputTokens}`,
					outputTokens: sql`${runs.outputTokens} + ${u.outputTokens}`,
					cacheReadTokens: sql`${runs.cacheReadTokens} + ${u.cacheReadTokens}`,
					cacheWriteTokens: sql`${runs.cacheWriteTokens} + ${u.cacheWriteTokens}`,
					webSearches: sql`${runs.webSearches} + ${u.webSearches}`,
					costMicros: sql`${runs.costMicros} + ${Math.round(u.costMicros)}`,
				})
				.where(mine(id));
		},

		async get(id: string): Promise<Run> {
			const [row] = await ex.select().from(runs).where(mine(id));
			if (!row) throw new NotFoundError("run");
			return toRun(row);
		},

		async isRetryable(id: string): Promise<boolean> {
			const [row] = await ex.select({ retryable: runs.retryable }).from(runs).where(mine(id));
			return row?.retryable ?? false;
		},

		async list(opts: { limit?: number; job?: string; before?: Date } = {}): Promise<Run[]> {
			const conds = [eq(runs.siteId, siteId)];
			if (opts.job) conds.push(eq(runs.job, opts.job));
			if (opts.before) conds.push(lt(runs.createdAt, opts.before));
			const rows = await ex
				.select()
				.from(runs)
				.where(and(...conds))
				.orderBy(desc(runs.createdAt))
				.limit(opts.limit ?? 50);
			return rows.map(toRun);
		},

		/** Sum of run cost since `since` (inclusive), in micro-dollars. */
		async spendSince(since: Date): Promise<{ totalMicros: number; byJob: { job: string; runs: number; costMicros: number }[] }> {
			const rows = await ex
				.select({ job: runs.job, n: sql<number>`count(*)::int`, micros: sql<string>`coalesce(sum(${runs.costMicros}), 0)` })
				.from(runs)
				.where(and(eq(runs.siteId, siteId), gte(runs.createdAt, since)))
				.groupBy(runs.job);
			const byJob = rows.map((r) => ({ job: r.job, runs: r.n, costMicros: Number(r.micros) }));
			return { totalMicros: byJob.reduce((s, r) => s + r.costMicros, 0), byJob };
		},
	};
}
