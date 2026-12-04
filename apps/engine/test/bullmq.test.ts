import { randomUUID } from "node:crypto";
import { Redis } from "ioredis";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { inject } from "vitest";
import { z } from "zod";
import { systemClock } from "../src/clock.ts";
import { createBullQueue, startBullWorker } from "../src/jobs/bullmq.ts";
import { defineJob } from "../src/jobs/types.ts";
import { createPostJob, testJobs } from "./fixtures.ts";
import { createTestEngine, type TestEngine } from "./harness.ts";

let failuresLeft = 1;
const transient = defineJob({
	name: "test-transient",
	description: "fails once with a network-like error",
	schedule: null,
	input: z.object({}),
	async handler(ctx) {
		if (failuresLeft-- > 0) throw new Error("ECONNRESET");
		await ctx.db.posts.create({ title: "made after retry", actor: ctx.actor, runId: ctx.runId });
	},
});

let t: TestEngine;
const queueName = `aeo-test-${randomUUID().slice(0, 8)}`;
const redis = () => new Redis(inject("redisUrl"), { maxRetriesPerRequest: null });
let queue: ReturnType<typeof createBullQueue>;
let worker: ReturnType<typeof startBullWorker>;

beforeAll(async () => {
	t = await createTestEngine({ jobs: [...testJobs, transient] });
	queue = createBullQueue({ connection: redis(), jobs: t.engine.jobs, queueName, retry: { attempts: 3, backoff: { type: "fixed", delay: 50 } } });
	// The worker runs jobs through the same runner as the tests; the clock is real so BullMQ timing works.
	worker = startBullWorker({ connection: redis(), runner: t.engine.runner, db: t.db, clock: systemClock, concurrency: 1, log: () => {}, queueName });
});
afterAll(async () => {
	await worker.close();
	await queue.queue.obliterate({ force: true });
	await queue.close();
	await t.close();
});

async function waitFor<T>(fn: () => Promise<T | undefined>, ms = 15_000): Promise<T> {
	const end = Date.now() + ms;
	for (;;) {
		const v = await fn();
		if (v !== undefined) return v;
		if (Date.now() > end) throw new Error("timed out");
		await new Promise((r) => setTimeout(r, 100));
	}
}

describe("BullMQ worker", () => {
	it("runs a queued job once even when it is queued twice", async () => {
		const site = await t.createSite();
		const job = { siteId: site.id, job: createPostJob.name, input: { title: "via redis" }, idempotencyKey: "op-1", trigger: "operator" as const };
		await queue.enqueue(job);
		await queue.enqueue(job);
		const run = await waitFor(async () => (await t.db.forSite(site.id).runs.list()).find((r) => r.status === "succeeded"));
		expect(run.idempotencyKey).toBe("op-1");
		await new Promise((r) => setTimeout(r, 300));
		expect(await t.db.forSite(site.id).posts.list()).toHaveLength(1);
	});

	it("retries a transient failure with backoff on the same run", async () => {
		const site = await t.createSite();
		await queue.enqueue({ siteId: site.id, job: transient.name, input: {}, idempotencyKey: "retry-1", trigger: "operator" });
		const run = await waitFor(async () => (await t.db.forSite(site.id).runs.list()).find((r) => r.status === "succeeded"));
		expect(run.attempts).toBe(2);
		expect(await t.db.forSite(site.id).posts.list()).toHaveLength(1);
	});

	it("keeps job schedulers in step with pause and resume", async () => {
		const scheduled = { ...createPostJob, name: "test-scheduled", schedule: "0 7 * * *" };
		const q = createBullQueue({ connection: redis(), jobs: new Map([[scheduled.name, scheduled]]), queueName: `${queueName}-s` });
		try {
			const site = await t.createSite({ timeZone: "Asia/Singapore" });
			await q.syncSchedules(site);
			expect(await q.queue.getJobSchedulers()).toEqual([]);
			await q.syncSchedules({ ...site, profile: { ...site.profile, paused: false } });
			const [s] = await q.queue.getJobSchedulers();
			expect(s).toMatchObject({ key: `${site.id}-test-scheduled`, pattern: "0 7 * * *", tz: "Asia/Singapore" });
			await q.syncSchedules(site);
			expect(await q.queue.getJobSchedulers()).toEqual([]);
		} finally {
			await q.queue.obliterate({ force: true });
			await q.close();
		}
	});
});
