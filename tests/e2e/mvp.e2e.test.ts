// The whole MVP at its seams: the admin API (primary seam, through the real
// worker) and the public HTTP seam (client stand-in → engine edge → BeMe's
// EmDash). Runs against the running aeo-mvp stack with the worker on the
// fixture model (MODEL_PORT=fixture), never Claude:
//
//   pnpm mvp:up && pnpm mvp:seed-beme
//   pnpm test:mvp        # recreates the worker with MODEL_PORT=fixture, runs this file, restores it
//
// Flow: approve a keyword via the API → run `write` via the API → the post
// passes the five gates and publishes to BeMe's EmDash → bemeapp.ai/blog/<slug>
// (stand-in 18310) serves server-rendered HTML with the canonical on
// https://bemeapp.ai, valid JSON-LD and a sitemap entry → one-click unpublish
// makes it 404. Plus: a colour edit in the admin shows on the blog within the
// profile TTL. BeMe's pause switch, daily cap, theme and knowledge are
// restored afterwards; one unpublished post per run stays in BeMe's records.
import { randomUUID } from "node:crypto";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import type { PostDetail, RunResponse, Site, SiteResponse, StoreStatusResponse } from "../../packages/contracts/src/index.ts";
import { createAuth } from "../../apps/engine/src/auth/index.ts";
import { systemClock } from "../../apps/engine/src/clock.ts";
import { engine, PORTS } from "../../infra/mvp/scripts/mvp.ts";
import { canonicalOf, get, jsonLdNodes, sitemapLocs } from "./http.js";

const API = `http://127.0.0.1:${PORTS.api}`;
const BLOG = `http://127.0.0.1:${PORTS.clientFirst}/blog`;
const ORIGIN = "https://bemeapp.ai";

let eng: Awaited<ReturnType<typeof engine>>;
let cookie = "";
let beme: Site;
/** Knowledge notes this run added; deleted afterwards so BeMe's demo knowledge stays clean. */
const addedChunks: string[] = [];
let restore: { paused: boolean; dailyCap: number; theme: Site["profile"]["theme"] };

async function api<T = any>(path: string, init: { method?: string; body?: unknown } = {}): Promise<{ status: number; body: T }> {
	const res = await fetch(`${API}${path}`, {
		method: init.method ?? "GET",
		// Every mutating request sends JSON (the API's CSRF rule), even with no body.
		headers: { cookie, ...(init.method && init.method !== "GET" ? { "content-type": "application/json" } : {}) },
		body: init.body === undefined ? (init.method && init.method !== "GET" ? "{}" : undefined) : JSON.stringify(init.body),
	});
	const text = await res.text();
	return { status: res.status, body: (text ? JSON.parse(text) : null) as T };
}

/** Poll until `probe` returns a value (the worker runs jobs asynchronously). */
async function until<T>(what: string, probe: () => Promise<T | undefined>, timeoutMs = 90_000): Promise<T> {
	const deadline = Date.now() + timeoutMs;
	while (Date.now() < deadline) {
		const v = await probe();
		if (v !== undefined) return v;
		await new Promise((r) => setTimeout(r, 1000));
	}
	throw new Error(`timed out: ${what}`);
}

async function waitRun(runId: string) {
	return until(`run ${runId} to finish`, async () => {
		const { body } = await api<RunResponse>(`/api/sites/${beme.id}/runs/${runId}`);
		return ["succeeded", "failed", "refused"].includes(body.run.status) ? body.run : undefined;
	});
}

async function sitemapUrls(): Promise<string[]> {
	const index = await get(`${BLOG}/sitemap.xml`);
	const urls: string[] = [];
	for (const loc of sitemapLocs(index.body)) {
		const child = await get(loc.replace(`${ORIGIN}/blog`, BLOG));
		if (child.status === 200) urls.push(...sitemapLocs(child.body));
	}
	return urls;
}

beforeAll(async () => {
	eng = await engine();
	// A dedicated e2e operator, reset on each run; its TOTP code comes from the engine (local only).
	const email = "e2e@kdi.local";
	const auth = createAuth({ db: eng.db, envelope: eng.envelope, clock: systemClock });
	await auth.createOperator(email);
	for (let attempt = 0; attempt < 2 && !cookie; attempt++) {
		if (attempt) await new Promise((r) => setTimeout(r, 31_000)); // a fresh TOTP step
		const res = await fetch(`${API}/api/auth/login`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email, code: await auth.currentCode(email) }) });
		if (res.ok) cookie = res.headers.get("set-cookie")!.split(";")[0]!;
	}
	expect(cookie, "operator login").not.toBe("");

	const sites = (await api<{ sites: Site[] }>("/api/sites")).body.sites;
	const found = sites.find((s) => s.profile.domain === "bemeapp.ai");
	if (!found) throw new Error("BeMe is not set up: run `pnpm mvp:seed-beme` first");
	beme = found;
	restore = { paused: beme.profile.paused, dailyCap: beme.profile.dailyCap, theme: beme.profile.theme };
	// Publishing needs the site live and a free slot today; both are put back afterwards.
	await api(`/api/sites/${beme.id}`, { method: "PATCH", body: { profile: { dailyCap: Math.min(50, beme.profile.dailyCap + 1) } } });
	await api(`/api/sites/${beme.id}/resume`, { method: "POST", body: {} });
}, 120_000);

afterAll(async () => {
	if (beme) {
		for (const id of addedChunks) await api(`/api/sites/${beme.id}/knowledge/chunks/${id}`, { method: "DELETE" });
		await api(`/api/sites/${beme.id}`, { method: "PATCH", body: { profile: { dailyCap: restore.dailyCap, theme: restore.theme } } });
		if (restore.paused) await api(`/api/sites/${beme.id}/pause`, { method: "POST", body: {} });
	}
	await eng?.close();
});

describe("MVP: BeMe end to end on the fixture model", () => {
	it("BeMe's store is connected", async () => {
		const { body } = await api<StoreStatusResponse>(`/api/sites/${beme.id}/store/status`);
		expect(body).toMatchObject({ status: "connected", hasToken: true, baseUrl: "http://engine-edge:8001/s/bemeapp-ai" });
	});

	it("approve → write → five gates → published on bemeapp.ai/blog → unpublish", async () => {
		const tag = randomUUID().slice(0, 6);
		const scope = eng.db.forSite(beme.id);
		// Knowledge the writer may cite: operator facts through the knowledge API.
		for (const text of [
			`BeMe e2e fact ${tag}: a creator can connect Telegram from Settings, then Profile, in about two minutes.`,
			`BeMe e2e fact ${tag}: replies pause when the credit balance reaches zero and resume after a top-up.`,
			`BeMe e2e fact ${tag}: every new account gets 600 free credits when it joins.`,
		]) {
			const note = await api(`/api/sites/${beme.id}/knowledge/notes`, { method: "POST", body: { text, title: `e2e ${tag}` } });
			expect(note.status).toBe(201);
			addedChunks.push(note.body.chunk.id);
		}
		// A research candidate to approve (research itself needs Claude and SERP data).
		const query = `how do beme credits work e2e ${tag}`;
		const kw = await scope.keywords.create({ question: query, template: "howto", intent: "informational" });

		const approved = await api(`/api/sites/${beme.id}/keywords/${kw.id}/approve`, { method: "POST", body: {} });
		expect(approved.status).toBe(200);
		expect(approved.body.keyword.status).toBe("approved");

		const started = await api<RunResponse>(`/api/sites/${beme.id}/jobs/write/run`, { method: "POST", body: { input: { keywordId: kw.id } } });
		expect(started.status).toBe(202);
		const write = await waitRun(started.body.run.id);
		expect(write.status, JSON.stringify(write)).toBe("succeeded");
		const postId = (write.output as { postId: string }).postId;

		const detail = await until("the post to be published", async () => {
			const { body } = await api<PostDetail>(`/api/sites/${beme.id}/posts/${postId}`);
			return ["published", "held"].includes(body.post.state) ? body : undefined;
		});
		expect(detail.failing, JSON.stringify(detail.failing)).toEqual([]);
		expect(detail.post.state).toBe("published");
		expect(detail.checks.map((c) => c.gate)).toEqual(["facts", "rules", "original", "structure", "review"]);
		expect(detail.checks.every((c) => c.pass)).toBe(true);
		const slug = detail.post.slug!;
		expect(detail.post.url).toBe(`${ORIGIN}/blog/${slug}`);

		// The public HTTP seam: through the bemeapp.ai stand-in's one /blog rewrite.
		const page = await get(`${BLOG}/${slug}`, { "user-agent": "GPTBot/1.2" });
		expect(page.status).toBe(200);
		expect(page.contentType).toContain("text/html");
		expect(canonicalOf(page.body)).toBe(`${ORIGIN}/blog/${slug}`);
		expect(page.body).not.toContain("<script type=\"module\"");
		expect(page.body).toContain(detail.draft!.answer.slice(0, 40));
		const nodes = jsonLdNodes(page.body);
		const types = nodes.flatMap((n) => [n["@type"]].flat());
		expect(types).toEqual(expect.arrayContaining(["BlogPosting", "BreadcrumbList", "HowTo", "FAQPage"]));
		const posting = nodes.find((n) => [n["@type"]].flat().includes("BlogPosting"));
		expect(posting.url ?? posting.mainEntityOfPage?.["@id"] ?? posting.mainEntityOfPage).toContain(`${ORIGIN}/blog/${slug}`);
		const howto = nodes.find((n) => [n["@type"]].flat().includes("HowTo"));
		expect(howto.step.length).toBeGreaterThanOrEqual(2);
		expect(await until("the sitemap entry", async () => ((await sitemapUrls()).includes(`${ORIGIN}/blog/${slug}`) ? true : undefined), 15_000)).toBe(true);

		// One-click unpublish.
		const un = await api<RunResponse>(`/api/sites/${beme.id}/posts/${postId}/unpublish`, { method: "POST", body: {} });
		expect(un.status).toBe(202);
		expect((await waitRun(un.body.run.id)).status).toBe("succeeded");
		expect((await get(`${BLOG}/${slug}`)).status).toBe(404);
		expect(await sitemapUrls()).not.toContain(`${ORIGIN}/blog/${slug}`);
		const audit = await api<{ entries: { action: string; subjectId: string; runId: string }[] }>(`/api/sites/${beme.id}/audit?limit=50`);
		expect(audit.body.entries).toEqual(
			expect.arrayContaining([
				expect.objectContaining({ action: "post.published", subjectId: postId }),
				expect.objectContaining({ action: "post.unpublished", subjectId: postId, runId: un.body.run.id }),
			]),
		);
	}, 240_000);

	it("a colour edit in the admin shows on the blog within the profile TTL, without a restart", async () => {
		const accent = "#0b57d0";
		const theme = { ...beme.profile.theme, colours: { ...beme.profile.theme.colours, accent } };
		const res = await api<SiteResponse>(`/api/sites/${beme.id}`, { method: "PATCH", body: { profile: { theme } } });
		expect(res.status).toBe(200);
		const started = Date.now();
		await until("the new accent on the blog", async () => ((await get(`${BLOG}/`)).body.includes(`--c-accent:${accent}`) ? true : undefined), 30_000);
		expect(Date.now() - started).toBeLessThan(30_000);
	}, 60_000);
});
