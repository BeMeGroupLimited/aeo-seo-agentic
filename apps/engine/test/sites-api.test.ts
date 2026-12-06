import type { Run, Site } from "@aeo/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createPostJob, testJobs } from "./fixtures.ts";
import { createTestEngine, type TestEngine } from "./harness.ts";

let t: TestEngine;
let cookie: string;
let email: string;
beforeAll(async () => {
	t = await createTestEngine({ jobs: testJobs });
	({ cookie, email } = await t.login());
});
afterAll(() => t.close());

const json = async <T>(res: Response) => (await res.json()) as T;

describe("sites API", () => {
	it("creates a site from a URL-sized input with safe defaults", async () => {
		const res = await t.request("/api/sites", { method: "POST", cookie, body: { profile: { name: "BeMe", domain: "BeMeApp.ai" } } });
		expect(res.status).toBe(201);
		const { site } = await json<{ site: Site }>(res);
		expect(site).toMatchObject({
			slug: "bemeapp-ai",
			profile: { domain: "bemeapp.ai", path: "/blog", hookupLevel: "B", language: "en", paused: true, store: { kind: "emdash" } },
		});
		const dup = await t.request("/api/sites", { method: "POST", cookie, body: { profile: { name: "BeMe again", domain: "bemeapp.ai" } } });
		expect(dup.status).toBe(409);
		const bad = await t.request("/api/sites", { method: "POST", cookie, body: { profile: { name: "x", domain: "not a domain" } } });
		expect(bad.status).toBe(400);
		expect(await json(bad)).toMatchObject({ error: { code: "bad_request" } });
	});

	it("updates profile fields, pauses and resumes, and audits each change", async () => {
		const created = await t.createSite();
		const id = created.id;
		const upd = await t.request(`/api/sites/${id}`, {
			method: "PATCH",
			cookie,
			body: { profile: { dailyCap: 3, forbiddenClaims: ["guaranteed returns"], callsToAction: [{ label: "Try BeMe", url: "https://bemeapp.ai/start", placement: "end" }] } },
		});
		expect(upd.status).toBe(200);
		const { site } = await json<{ site: Site }>(upd);
		expect(site.profile).toMatchObject({ dailyCap: 3, forbiddenClaims: ["guaranteed returns"], name: created.profile.name, paused: true });

		expect((await t.request(`/api/sites/${id}`, { method: "PATCH", cookie, body: { profile: { paused: false } } })).status).toBe(400);
		expect((await json<{ site: Site }>(await t.request(`/api/sites/${id}/resume`, { method: "POST", cookie, body: {} }))).site.profile.paused).toBe(false);
		expect((await json<{ site: Site }>(await t.request(`/api/sites/${id}/pause`, { method: "POST", cookie, body: {} }))).site.profile.paused).toBe(true);

		const { entries } = await json<{ entries: { action: string; actor: string }[] }>(await t.request(`/api/sites/${id}/audit`, { cookie }));
		expect(entries.map((e) => e.action)).toEqual(expect.arrayContaining(["site.created", "site.updated", "site.resumed", "site.paused"]));
		expect(entries.find((e) => e.action === "site.paused")!.actor).toBe(`operator:${email}`);
	});

	it("lists and gets sites; unknown ids are 404", async () => {
		const site = await t.createSite();
		const { sites } = await json<{ sites: Site[] }>(await t.request("/api/sites", { cookie }));
		expect(sites.some((s) => s.id === site.id)).toBe(true);
		expect((await t.request(`/api/sites/${site.id}`, { cookie })).status).toBe(200);
		expect((await t.request("/api/sites/00000000-0000-4000-8000-000000000000", { cookie })).status).toBe(404);
		expect((await t.request("/api/sites/not-a-uuid", { cookie })).status).toBe(404);
	});

	it("runs a job now, once per idempotency key, and lists its runs", async () => {
		const site = await t.createSite();
		const jobs = await json<{ jobs: { name: string }[] }>(await t.request(`/api/sites/${site.id}/jobs`, { cookie }));
		expect(jobs.jobs.map((j) => j.name)).toContain(createPostJob.name);

		const body = { input: { title: "from the admin" }, idempotencyKey: "click-1" };
		const res = await t.request(`/api/sites/${site.id}/jobs/${createPostJob.name}/run`, { method: "POST", cookie, body });
		expect(res.status).toBe(202);
		const { run } = await json<{ run: Run }>(res);
		expect(run).toMatchObject({ job: createPostJob.name, trigger: "operator", status: "succeeded" });
		await t.request(`/api/sites/${site.id}/jobs/${createPostJob.name}/run`, { method: "POST", cookie, body });
		expect(await t.db.forSite(site.id).posts.list()).toHaveLength(1);

		const { runs } = await json<{ runs: Run[] }>(await t.request(`/api/sites/${site.id}/runs`, { cookie }));
		expect(runs.map((r) => r.id)).toEqual([run.id]);
		expect((await t.request(`/api/sites/${site.id}/jobs/nope/run`, { method: "POST", cookie, body: {} })).status).toBe(404);
		expect((await t.request(`/api/sites/${site.id}/jobs/${createPostJob.name}/run`, { method: "POST", cookie, body: { input: {} } })).status).toBe(400);
	});

	it("reports spend against the budget", async () => {
		const site = await t.createSite({ monthlyBudgetUsd: 120 });
		const spend = await json<Record<string, unknown>>(await t.request(`/api/sites/${site.id}/spend`, { cookie }));
		expect(spend).toMatchObject({ month: "2026-12", monthToDateUsd: 0, monthlyBudgetUsd: 120, remainingUsd: 120, budgetReached: false, byJob: [], alerts: [] });
	});
});

describe("site icon", () => {
	it("stores an https icon or an inline PNG, clears it, and refuses anything else", async () => {
		const site = await t.createSite();
		const patch = (icon: unknown) => t.request(`/api/sites/${site.id}`, { method: "PATCH", cookie, body: { profile: { icon } } });
		expect(site.profile.icon).toBeNull();

		const byUrl = await patch("https://example.com/favicon.ico");
		expect(byUrl.status).toBe(200);
		expect((await json<{ site: Site }>(byUrl)).site.profile.icon).toBe("https://example.com/favicon.ico");

		const png = "data:image/png;base64,iVBORw0KGgo=";
		const inline = await patch(png);
		expect(inline.status).toBe(200);
		expect((await json<{ site: Site }>(inline)).site.profile.icon).toBe(png);

		for (const bad of ["http://example.com/i.png", "javascript:alert(1)", "data:image/svg+xml;base64,PHN2Zz4=", `data:image/png;base64,${"A".repeat(150_000)}`]) {
			expect((await patch(bad)).status).toBe(400);
		}

		const cleared = await patch(null);
		expect((await json<{ site: Site }>(cleared)).site.profile.icon).toBeNull();
	});
});
