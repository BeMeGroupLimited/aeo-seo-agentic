import type { Run, RunTrigger } from "@aeo/contracts";
import type { Clock } from "../clock.ts";
import type { Database } from "../db/scoped.ts";
import { BudgetExceededError, EngineError, NotFoundError, ValidationError } from "../errors.ts";
import type { ModelRouter } from "../model/router.ts";
import type { Secrets } from "../secrets/index.ts";
import type { StoreResolver } from "../stores/index.ts";
import type { ContentStore } from "../stores/content-store.ts";
import type { JobContext, JobDefinition } from "./types.ts";

export const IDEMPOTENCY_KEY = /^[A-Za-z0-9_.-]{1,160}$/;

export interface RunJobParams {
	name: string;
	siteId: string;
	input?: unknown;
	/** Same key → same run → no duplicate effects. Letters, digits, `_`, `.` and `-` only (never `:`). */
	idempotencyKey: string;
	trigger?: RunTrigger;
}

export interface RunJobResult {
	run: Run;
	/** True when an earlier run with the same key already succeeded or is still running; nothing was executed. */
	deduplicated: boolean;
}

export interface FollowUp {
	siteId: string;
	job: string;
	input: Record<string, unknown>;
	idempotencyKey: string;
	trigger: RunTrigger;
}

export interface JobRunnerDeps {
	db: Database;
	router: ModelRouter;
	clock: Clock;
	secrets: Secrets;
	storeResolver: StoreResolver;
	jobs: ReadonlyMap<string, JobDefinition>;
	/** Where follow-up jobs go (BullMQ in prod, inline in tests). */
	enqueue: (job: FollowUp) => Promise<void>;
	/** A running run older than this is considered abandoned and may be claimed again. */
	staleAfterMs?: number;
	log?: (message: string, data?: Record<string, unknown>) => void;
}

/**
 * The job runner: the engine's primary seam. BullMQ workers and tests both
 * call `runJob`. Every execution has one `runs` row keyed by
 * (site, job, idempotency key); a succeeded run is never executed again.
 * Handler errors do not throw: they end the run as failed (or refused for a
 * budget stop) and `retryable` says whether the queue should try again.
 */
export function createJobRunner(deps: JobRunnerDeps) {
	const { db, router, clock, secrets, storeResolver, jobs } = deps;
	const staleAfterMs = deps.staleAfterMs ?? 30 * 60_000;
	const log = deps.log ?? (() => {});

	async function runJob(params: RunJobParams): Promise<RunJobResult> {
		const def = jobs.get(params.name);
		if (!def) throw new NotFoundError(`job ${params.name}`);
		if (!IDEMPOTENCY_KEY.test(params.idempotencyKey)) throw new ValidationError("idempotency key may contain only letters, digits, _, . and -");
		const scope = db.forSite(params.siteId);
		const site = await scope.site.get();
		const parsed = def.input.safeParse(params.input ?? {});
		if (!parsed.success) throw new ValidationError(`invalid input for job ${def.name}`, parsed.error.issues);

		const { run } = await scope.runs.insertOrGet({
			job: def.name,
			idempotencyKey: params.idempotencyKey,
			trigger: params.trigger ?? "operator",
			input: parsed.data,
			createdAt: clock.now(),
		});
		if (run.status === "succeeded") return { run, deduplicated: true };
		const now = clock.now();
		const claimed = await scope.runs.claim(run.id, now, new Date(now.getTime() - staleAfterMs));
		if (!claimed) return { run: await scope.runs.get(run.id), deduplicated: true };

		const actor = `job:${def.name}`;
		let store: ContentStore | null = null;
		const followUps: FollowUp[] = [];
		const siteSecrets = secrets.forSite(site.id);
		const ctx: JobContext = {
			site,
			runId: claimed.id,
			input: parsed.data,
			trigger: claimed.trigger,
			actor,
			db: scope,
			model: { call: (req) => router.call({ ...req, siteId: site.id, runId: claimed.id }) },
			store: () => (store ??= storeResolver(site, siteSecrets)),
			secrets: siteSecrets,
			clock,
			// Follow-ups are queued only after this run succeeds.
			enqueue: async (j) => {
				if (!jobs.has(j.name)) throw new NotFoundError(`job ${j.name}`);
				if (!IDEMPOTENCY_KEY.test(j.idempotencyKey)) throw new ValidationError("idempotency key may contain only letters, digits, _, . and -");
				followUps.push({ siteId: site.id, job: j.name, input: j.input ?? {}, idempotencyKey: j.idempotencyKey, trigger: "event" });
			},
			log: (message, data) => log(message, { siteId: site.id, job: def.name, runId: claimed.id, ...data }),
		};

		try {
			const output = await def.handler(ctx);
			const done = await scope.runs.finish(claimed.id, { status: "succeeded", finishedAt: clock.now(), output: output ?? null });
			for (const f of followUps) await deps.enqueue(f);
			return { run: done, deduplicated: false };
		} catch (err) {
			const e = err instanceof Error ? err : new Error(String(err));
			const engineErr = e instanceof EngineError ? e : null;
			const failed = await scope.runs.finish(claimed.id, {
				status: e instanceof BudgetExceededError ? "refused" : "failed",
				finishedAt: clock.now(),
				error: e.message.slice(0, 2000),
				errorCode: engineErr?.code ?? "internal",
				// Unknown errors (network, database) are retried; typed engine errors say for themselves.
				retryable: engineErr ? engineErr.retryable : true,
			});
			log("run failed", { siteId: site.id, job: def.name, runId: claimed.id, error: e.message });
			return { run: failed, deduplicated: false };
		}
	}

	return { runJob, jobs };
}
export type JobRunner = ReturnType<typeof createJobRunner>;
