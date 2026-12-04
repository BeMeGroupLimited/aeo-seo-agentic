import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { planSchedules } from "../src/jobs/schedules.ts";
import { chainJob, createPostJob, flaky, testJobs } from "./fixtures.ts";
import { createTestEngine, type TestEngine } from "./harness.ts";

let t: TestEngine;
beforeAll(async () => {
	t = await createTestEngine({ jobs: testJobs });
});
afterAll(() => t.close());

describe("job runner", () => {
	it("re-running with the same idempotency key has no duplicate effects", async () => {
		const site = await t.createSite();
		const first = await t.runJob({ name: createPostJob.name, siteId: site.id, input: { title: "once" }, idempotencyKey: "daily-2026-12-01" });
		const second = await t.runJob({ name: createPostJob.name, siteId: site.id, input: { title: "once" }, idempotencyKey: "daily-2026-12-01" });
		expect(first.deduplicated).toBe(false);
		expect(second).toMatchObject({ deduplicated: true, run: { id: first.run.id, status: "succeeded" } });
		expect(await t.db.forSite(site.id).posts.list()).toHaveLength(1);
		expect(await t.db.forSite(site.id).runs.list()).toHaveLength(1);

		await t.runJob({ name: createPostJob.name, siteId: site.id, input: { title: "next day" }, idempotencyKey: "daily-2026-12-02" });
		expect(await t.db.forSite(site.id).posts.list()).toHaveLength(2);
	});

	it("records a failed run as retryable and completes it on retry with the same key", async () => {
		const site = await t.createSite();
		const first = await t.runJob({ name: flaky.name, siteId: site.id, idempotencyKey: "flaky-1" });
		expect(first.run).toMatchObject({ status: "failed", errorCode: "internal", attempts: 1 });
		expect(await t.db.forSite(site.id).runs.isRetryable(first.run.id)).toBe(true);

		const retry = await t.runJob({ name: flaky.name, siteId: site.id, idempotencyKey: "flaky-1" });
		expect(retry.run).toMatchObject({ id: first.run.id, status: "succeeded", attempts: 2, error: null });
		expect(await t.db.forSite(site.id).posts.list()).toHaveLength(1);
	});

	it("runs follow-up jobs after the parent succeeds, directly and through run-now", async () => {
		const site = await t.createSite();
		const direct = await t.runJob({ name: chainJob.name, siteId: site.id, input: { title: "follow-up" }, idempotencyKey: "chain-1" });
		expect(direct.run.status).toBe("succeeded");
		const runs = await t.db.forSite(site.id).runs.list();
		expect(runs.find((r) => r.job === createPostJob.name)).toMatchObject({ status: "succeeded", trigger: "event" });

		const { cookie } = await t.login();
		const res = await t.request(`/api/sites/${site.id}/jobs/${chainJob.name}/run`, { method: "POST", cookie, body: { input: { title: "via api" } } });
		expect(res.status).toBe(202);
		expect((await t.db.forSite(site.id).posts.list()).map((p) => p.title).sort()).toEqual(["follow-up", "via api"]);

		await t.runJob({ name: chainJob.name, siteId: site.id, input: { title: "never", fail: true }, idempotencyKey: "chain-2" });
		expect((await t.db.forSite(site.id).posts.list()).some((p) => p.title === "never")).toBe(false);
	});

	it("rejects unknown jobs, bad input and keys with a colon", async () => {
		const site = await t.createSite();
		await expect(t.runJob({ name: "nope", siteId: site.id, idempotencyKey: "k" })).rejects.toThrow(/not found/);
		await expect(t.runJob({ name: createPostJob.name, siteId: site.id, input: {}, idempotencyKey: "k" })).rejects.toThrow(/invalid input/);
		await expect(t.runJob({ name: createPostJob.name, siteId: site.id, input: { title: "x" }, idempotencyKey: "a:b" })).rejects.toThrow(/idempotency key/);
	});

	it("schedules jobs in the site's time zone only while the site is not paused", async () => {
		const site = await t.createSite({ timeZone: "Asia/Singapore" });
		const jobs = [{ ...createPostJob, schedule: "0 7 * * *" }, flaky];
		expect(site.profile.paused).toBe(true);
		expect(planSchedules(site, jobs).keep).toEqual([]);
		const resumed = await t.engine.sites.setPaused(site.id, false, "test");
		expect(planSchedules(resumed, jobs)).toEqual({
			keep: [{ schedulerId: `${site.id}-test-create-post`, siteId: site.id, job: "test-create-post", pattern: "0 7 * * *", timeZone: "Asia/Singapore" }],
			remove: [`${site.id}-test-flaky`],
		});
	});
});
