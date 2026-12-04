import { POST_STATES, POST_TRANSITIONS, type PostState } from "@aeo/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { advancePost, testJobs } from "./fixtures.ts";
import { createTestEngine, type TestEngine } from "./harness.ts";

let t: TestEngine;
beforeAll(async () => {
	t = await createTestEngine({ jobs: testJobs });
});
afterAll(() => t.close());

let n = 0;
async function advance(siteId: string, postId: string, to: PostState) {
	return t.runJob({ name: advancePost.name, siteId, input: { postId, to }, idempotencyKey: `adv-${n++}` });
}

describe("post state machine", () => {
	it("walks the happy path to published and unpublished, auditing reader-visible changes with the run id", async () => {
		const site = await t.createSite();
		const post = await t.db.forSite(site.id).posts.create({ actor: "test" });
		const runs: Record<string, string> = {};
		for (const to of ["approved", "briefed", "drafted", "checked", "published", "unpublished"] as const) {
			const { run } = await advance(site.id, post.id, to);
			expect(run.status).toBe("succeeded");
			runs[to] = run.id;
		}
		expect((await t.db.forSite(site.id).posts.get(post.id)).state).toBe("unpublished");

		const audit = await t.db.forSite(site.id).audit.list({ limit: 100 });
		const published = audit.find((e) => e.action === "post.published")!;
		const unpublished = audit.find((e) => e.action === "post.unpublished")!;
		expect(published).toMatchObject({ runId: runs.published, subjectId: post.id, actor: "job:test-advance-post", detail: { from: "checked", to: "published" } });
		expect(unpublished).toMatchObject({ runId: runs.unpublished, detail: { from: "published", to: "unpublished" } });
	});

	it("holds a post on a failed gate and lets a person release or drop it", async () => {
		const site = await t.createSite();
		const scope = t.db.forSite(site.id);
		const p1 = await scope.posts.create({ actor: "test", state: "approved" });
		for (const to of ["briefed", "drafted", "checked", "held", "published"] as const) await advance(site.id, p1.id, to);
		expect((await scope.posts.get(p1.id)).state).toBe("published");

		const p2 = await scope.posts.create({ actor: "test", state: "approved" });
		for (const to of ["briefed", "drafted", "held", "dropped"] as const) await advance(site.id, p2.id, to);
		expect((await scope.posts.get(p2.id)).state).toBe("dropped");
	});

	it("fails the run on an illegal transition and leaves the post unchanged", async () => {
		const site = await t.createSite();
		const post = await t.db.forSite(site.id).posts.create({ actor: "test" });
		const { run } = await advance(site.id, post.id, "published");
		expect(run).toMatchObject({ status: "failed", errorCode: "illegal_transition" });
		expect(run.error).toContain("candidate to published");
		expect((await t.db.forSite(site.id).posts.get(post.id)).state).toBe("candidate");
		expect((await t.db.forSite(site.id).audit.list()).some((e) => e.action === "post.published")).toBe(false);
	});

	it("rejects every transition not in the table and terminal states go nowhere", async () => {
		const site = await t.createSite();
		const scope = t.db.forSite(site.id);
		for (const to of POST_STATES) {
			const post = await scope.posts.create({ actor: "test" });
			const allowed = POST_TRANSITIONS.candidate.includes(to);
			const attempt = scope.posts.transition(post.id, to, { actor: "test", runId: null });
			if (allowed) await expect(attempt).resolves.toMatchObject({ state: to });
			else await expect(attempt).rejects.toThrow();
		}
		expect(POST_TRANSITIONS.dropped).toEqual([]);
		expect(POST_TRANSITIONS.merged).toEqual([]);
	});

	it("refuses a publish without a run id", async () => {
		const site = await t.createSite();
		const scope = t.db.forSite(site.id);
		const post = await scope.posts.create({ actor: "test", state: "approved" });
		for (const to of ["briefed", "drafted", "checked"] as const) await scope.posts.transition(post.id, to, { actor: "test" });
		await expect(scope.posts.transition(post.id, "published", { actor: "test" })).rejects.toThrow(/run id/);
	});
});
