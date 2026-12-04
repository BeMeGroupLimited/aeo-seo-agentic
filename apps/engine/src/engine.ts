/**
 * Composition root: wires the modules together. Production (`main.ts`) and
 * tests (`test/harness.ts`) both build the engine here and differ only in the
 * ports they pass (model, store, clock, queue).
 */
import { createAuth, type AuthConfig } from "./auth/index.ts";
import type { Clock } from "./clock.ts";
import type { Database } from "./db/scoped.ts";
import { createApp } from "./http/app.ts";
import { createInlineQueue, type JobQueue } from "./jobs/queue.ts";
import { createJobRegistry } from "./jobs/registry.ts";
import { createJobRunner, type FollowUp, type JobRunner } from "./jobs/runner.ts";
import type { JobDefinition } from "./jobs/types.ts";
import type { ModelPort } from "./model/port.ts";
import { createModelRouter, type ModelRouterConfig } from "./model/router.ts";
import { createSecrets } from "./secrets/index.ts";
import type { Envelope } from "./secrets/envelope.ts";
import { createSitesService } from "./sites/index.ts";
import type { StoreResolver } from "./stores/index.ts";

export interface EngineOptions {
	db: Database;
	clock: Clock;
	envelope: Envelope;
	modelPort: ModelPort;
	modelConfig: ModelRouterConfig;
	storeResolver: StoreResolver;
	jobs: readonly JobDefinition[];
	/** Build the queue; defaults to an in-process queue that runs jobs immediately. */
	createQueue?: (ctx: { jobs: ReadonlyMap<string, JobDefinition>; run: (job: FollowUp) => Promise<unknown> }) => JobQueue;
	devLogin?: boolean;
	cookieSecure?: "auto" | boolean;
	trustProxy?: boolean;
	auth?: Partial<AuthConfig>;
	log?: (message: string, data?: Record<string, unknown>) => void;
	/** ENGINE_INTERNAL_KEY: signs the per-site tokens for /internal/* (site containers' live profile). */
	internalKey?: string | null;
}

export function createEngine(opts: EngineOptions) {
	const { db, clock, envelope } = opts;
	const log = opts.log ?? (() => {});
	const jobs = createJobRegistry(opts.jobs);
	const secrets = createSecrets({ db, envelope });
	const router = createModelRouter({ db, port: opts.modelPort, clock, config: opts.modelConfig });

	let runner: JobRunner | null = null;
	const runFollowUp = (j: FollowUp) =>
		runner!.runJob({ name: j.job, siteId: j.siteId, input: j.input, idempotencyKey: j.idempotencyKey, trigger: j.trigger });
	const queue = (opts.createQueue ?? ((ctx) => createInlineQueue(ctx.run)))({ jobs, run: runFollowUp });
	runner = createJobRunner({ db, router, clock, secrets, storeResolver: opts.storeResolver, jobs, enqueue: (j) => queue.enqueue(j), log });

	const auth = createAuth({ db, envelope, clock, config: opts.auth });
	const sites = createSitesService({ db, queue });
	const app = createApp({
		db,
		clock,
		auth,
		sites,
		secrets,
		queue,
		jobs,
		devLogin: opts.devLogin ?? false,
		cookieSecure: opts.cookieSecure ?? "auto",
		trustProxy: opts.trustProxy ?? false,
		internalKey: opts.internalKey ?? null,
		log,
	});

	return {
		db,
		clock,
		jobs,
		secrets,
		router,
		runner,
		runJob: runner.runJob,
		queue,
		auth,
		sites,
		app,
		async close() {
			await queue.close();
			await db.close();
		},
	};
}
export type Engine = ReturnType<typeof createEngine>;
