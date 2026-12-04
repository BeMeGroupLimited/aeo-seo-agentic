import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createPostJob, testJobs } from "./fixtures.ts";
import { createTestEngine, type TestEngine } from "./harness.ts";

let t: TestEngine;
beforeAll(async () => {
	t = await createTestEngine({ jobs: testJobs });
});
afterAll(() => t.close());

describe("site isolation", () => {
	it("keeps one site's data invisible to another at the job runner and in the data layer", async () => {
		const a = await t.createSite();
		const b = await t.createSite();
		const { run } = await t.runJob({ name: createPostJob.name, siteId: a.id, input: { title: "A only" }, idempotencyKey: "iso-1" });
		const postId = (run.output as { postId: string }).postId;
		await t.db.forSite(a.id).kbChunks.create({ source: "human", text: "A's fact" });
		await t.engine.secrets.forSite(a.id).put("emdash-token", "a-token");

		const scopeB = t.db.forSite(b.id);
		expect(await scopeB.posts.list()).toEqual([]);
		await expect(scopeB.posts.get(postId)).rejects.toThrow(/not found/);
		await expect(scopeB.posts.transition(postId, "briefed", { actor: "test" })).rejects.toThrow(/not found/);
		expect(await scopeB.runs.list()).toEqual([]);
		await expect(scopeB.runs.get(run.id)).rejects.toThrow(/not found/);
		expect(await scopeB.kbChunks.list()).toEqual([]);
		expect(await t.engine.secrets.forSite(b.id).reveal("emdash-token")).toBeNull();
		expect((await scopeB.audit.list()).some((e) => e.subjectId === postId)).toBe(false);

		expect((await t.db.forSite(a.id).posts.list()).map((p) => p.id)).toEqual([postId]);
	});

	it("does not serve one site's run under another site's URL", async () => {
		const a = await t.createSite();
		const b = await t.createSite();
		const { run } = await t.runJob({ name: createPostJob.name, siteId: a.id, input: { title: "x" }, idempotencyKey: "iso-2" });
		const { cookie } = await t.login();
		expect((await t.request(`/api/sites/${a.id}/runs/${run.id}`, { cookie })).status).toBe(200);
		expect((await t.request(`/api/sites/${b.id}/runs/${run.id}`, { cookie })).status).toBe(404);
		const listB = (await (await t.request(`/api/sites/${b.id}/runs`, { cookie })).json()) as { runs: unknown[] };
		expect(listB.runs).toEqual([]);
	});

	it("has no import of the table definitions outside src/db", async () => {
		const src = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../src");
		const offenders: string[] = [];
		for (const entry of await readdir(src, { recursive: true })) {
			const file = path.join(src, entry);
			if (!file.endsWith(".ts") || file.startsWith(path.join(src, "db") + path.sep)) continue;
			const text = await readFile(file, "utf8");
			if (/from\s+["'][^"']*db\/(schema|client)(\.ts)?["']/.test(text)) offenders.push(entry);
		}
		expect([...new Set(offenders)]).toEqual([]);
	});
});
