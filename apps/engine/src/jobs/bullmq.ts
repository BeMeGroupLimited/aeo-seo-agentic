import type { Site } from "@aeo/contracts";
import { Queue, UnrecoverableError, Worker, type ConnectionOptions } from "bullmq";
import { localDate, type Clock } from "../clock.ts";
import type { Database } from "../db/scoped.ts";
import type { JobQueue } from "./queue.ts";
import type { FollowUp, JobRunner } from "./runner.ts";
import { planSchedules } from "./schedules.ts";
import type { JobDefinition } from "./types.ts";

export const QUEUE_NAME = "aeo-jobs";

interface QueuedData {
	siteId: string;
	job: string;
	input: Record<string, unknown>;
	/** Absent for scheduler-made jobs; the worker derives `sched-<local date>`. */
	idempotencyKey?: string;
	trigger: FollowUp["trigger"];
}

export interface RetryPolicy {
	attempts: number;
	backoff: { type: "exponential" | "fixed"; delay: number };
}
/** Four tries: now, then after 30 s, 60 s and 120 s. */
export const DEFAULT_RETRY: RetryPolicy = { attempts: 4, backoff: { type: "exponential", delay: 30_000 } };

/** BullMQ job id: no `:` allowed (BullMQ uses it internally). */
const jobId = (j: FollowUp) => `${j.siteId}-${j.job}-${j.idempotencyKey}`.replace(/[^A-Za-z0-9_.-]/g, "_");

export function createBullQueue(opts: { connection: ConnectionOptions; jobs: ReadonlyMap<string, JobDefinition>; queueName?: string; retry?: RetryPolicy }) {
	const retry = opts.retry ?? DEFAULT_RETRY;
	const queue = new Queue<QueuedData>(opts.queueName ?? QUEUE_NAME, {
		connection: opts.connection,
		defaultJobOptions: { ...retry, removeOnComplete: { age: 7 * 24 * 3600, count: 5000 }, removeOnFail: { age: 30 * 24 * 3600 } },
	});
	const port: JobQueue & { queue: Queue<QueuedData> } = {
		queue,
		async enqueue(j) {
			await queue.add(j.job, { siteId: j.siteId, job: j.job, input: j.input, idempotencyKey: j.idempotencyKey, trigger: j.trigger }, { jobId: jobId(j) });
		},
		async syncSchedules(site: Site) {
			const plan = planSchedules(site, [...opts.jobs.values()]);
			for (const s of plan.keep) {
				await queue.upsertJobScheduler(
					s.schedulerId,
					{ pattern: s.pattern, tz: s.timeZone },
					{ name: s.job, data: { siteId: s.siteId, job: s.job, input: {}, trigger: "schedule" }, opts: retry },
				);
			}
			for (const id of plan.remove) await queue.removeJobScheduler(id);
		},
		close: () => queue.close(),
	};
	return port;
}

/**
 * The worker process: pulls jobs from Redis and runs them through the job
 * runner. A failed run that is retryable is thrown back to BullMQ, which
 * retries with exponential backoff; anything else completes the BullMQ job.
 */
export function startBullWorker(opts: {
	connection: ConnectionOptions;
	runner: JobRunner;
	db: Database;
	clock: Clock;
	concurrency: number;
	log: (message: string, data?: Record<string, unknown>) => void;
	queueName?: string;
}) {
	const worker = new Worker<QueuedData>(
		opts.queueName ?? QUEUE_NAME,
		async (job) => {
			const d = job.data;
			let key = d.idempotencyKey;
			if (!key) {
				const site = await opts.db.forSite(d.siteId).site.get();
				key = `sched-${localDate(opts.clock.now(), site.profile.timeZone)}`;
			}
			const { run, deduplicated } = await opts.runner.runJob({ name: d.job, siteId: d.siteId, input: d.input, idempotencyKey: key, trigger: d.trigger });
			opts.log("run finished", { runId: run.id, job: run.job, status: run.status, deduplicated, attempt: job.attemptsMade + 1 });
			if (run.status === "failed") {
				const retryable = await opts.db.forSite(d.siteId).runs.isRetryable(run.id);
				if (retryable) throw new Error(run.error ?? "run failed");
				throw new UnrecoverableError(run.error ?? "run failed");
			}
			return { runId: run.id, status: run.status };
		},
		{ connection: opts.connection, concurrency: opts.concurrency },
	);
	worker.on("error", (err) => opts.log("worker error", { error: err.message }));
	return worker;
}
