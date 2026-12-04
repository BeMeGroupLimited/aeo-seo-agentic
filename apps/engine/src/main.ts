/**
 * Engine entry point. One deployable, two modes:
 *   node src/main.ts api     HTTP API for the admin UI
 *   node src/main.ts worker  BullMQ worker that runs jobs and keeps schedules in sync
 */
import { serve } from "@hono/node-server";
import { Redis } from "ioredis";
import { devLoginAllowed } from "./auth/index.ts";
import { systemClock } from "./clock.ts";
import { loadConfig } from "./config.ts";
import { createPool } from "./db/pool.ts";
import { runMigrations } from "./db/migrate.ts";
import { createDatabase } from "./db/scoped.ts";
import { createEngine } from "./engine.ts";
import { createBullQueue, startBullWorker } from "./jobs/bullmq.ts";
import { createAnthropicPort } from "./model/anthropic.ts";
import { createFixtureModelPort } from "./model/fixture.ts";
import type { ModelPort } from "./model/port.ts";
import { moduleJobs } from "./modules.ts";
import { createEnvelope, parseKeyring } from "./secrets/envelope.ts";
import { defaultStoreResolver } from "./stores/index.ts";

const mode = process.argv[2] ?? process.env.ENGINE_MODE;
if (mode !== "api" && mode !== "worker") {
	console.error("usage: node src/main.ts api|worker");
	process.exit(2);
}

const log = (message: string, data?: Record<string, unknown>) =>
	console.log(JSON.stringify({ t: new Date().toISOString(), mode, msg: message, ...data }));

const config = loadConfig();
const pool = createPool(config.DATABASE_URL, mode === "api" ? 10 : 5);
if (config.MIGRATE_ON_START === "1") {
	await runMigrations(pool);
	log("migrations applied");
}
const db = createDatabase(pool);
const envelope = createEnvelope(parseKeyring(config.ENGINE_MASTER_KEYS, config.ENGINE_MASTER_KEY_CURRENT));
// BullMQ needs maxRetriesPerRequest: null on connections used by workers.
const connection = () => new Redis(config.REDIS_URL, { maxRetriesPerRequest: null });

// The API never calls the model; only the worker needs an API key.
const noModel: ModelPort = {
	complete: () => Promise.reject(new Error("model calls run in the worker, not the API")),
};
const modelPort =
	mode !== "worker" ? noModel : config.MODEL_PORT === "fixture" ? createFixtureModelPort() : createAnthropicPort({ apiKey: config.ANTHROPIC_API_KEY });
if (mode === "worker" && config.MODEL_PORT === "fixture") log("warning: MODEL_PORT=fixture: model calls get deterministic test replies, not Claude");

const engine = createEngine({
	db,
	clock: systemClock,
	envelope,
	modelPort,
	modelConfig: { defaultModel: config.MODEL_DEFAULT, agents: config.MODEL_AGENTS },
	storeResolver: defaultStoreResolver,
	jobs: moduleJobs,
	createQueue: ({ jobs }) => createBullQueue({ connection: connection(), jobs }),
	devLogin: devLoginAllowed(process.env, config.API_HOST),
	cookieSecure: config.COOKIE_SECURE === "auto" ? "auto" : config.COOKIE_SECURE === "true",
	trustProxy: config.TRUST_PROXY === "1",
	auth: { sessionTtlMs: config.SESSION_TTL_HOURS * 3600_000 },
	internalKey: config.ENGINE_INTERNAL_KEY ?? null,
	log,
});

const shutdown: (() => Promise<unknown>)[] = [];

if (mode === "api") {
	const server = serve({ fetch: engine.app.fetch, hostname: config.API_HOST, port: config.API_PORT }, (info) =>
		log("api listening", { host: info.address, port: info.port, devLogin: devLoginAllowed(process.env, config.API_HOST) }),
	);
	shutdown.push(() => new Promise((resolve) => server.close(resolve)));
} else {
	if (!config.ANTHROPIC_API_KEY && config.MODEL_PORT === "anthropic") log("warning: ANTHROPIC_API_KEY is not set; model calls will fail");
	const worker = startBullWorker({ connection: connection(), runner: engine.runner, db, clock: systemClock, concurrency: config.WORKER_CONCURRENCY, log });
	const syncAll = async () => {
		for (const site of await db.sites.list()) await engine.queue.syncSchedules(site);
	};
	await syncAll();
	const timer = setInterval(() => syncAll().catch((e) => log("schedule sync failed", { error: (e as Error).message })), 5 * 60_000);
	shutdown.push(async () => clearInterval(timer), () => worker.close());
	log("worker started", { jobs: [...engine.jobs.keys()], concurrency: config.WORKER_CONCURRENCY });
}

let stopping = false;
for (const signal of ["SIGINT", "SIGTERM"] as const) {
	process.on(signal, async () => {
		if (stopping) return;
		stopping = true;
		log("shutting down", { signal });
		for (const fn of shutdown) await fn().catch(() => {});
		await engine.close().catch(() => {});
		process.exit(0);
	});
}
