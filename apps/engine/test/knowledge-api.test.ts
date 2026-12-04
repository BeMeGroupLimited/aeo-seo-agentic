import type { BrandPack, BrandPackApproveResponse, ChunkListResponse, ChunkResponse, KnowledgeStatusResponse, Site } from "@aeo/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addAgentLearning, configureKnowledge, resetKnowledgePorts, retrieve, similarity } from "../src/knowledge/index.ts";
import { createTestEngine, type TestEngine } from "./harness.ts";

let t: TestEngine;
let cookie: string;
beforeAll(async () => {
	t = await createTestEngine();
	({ cookie } = await t.login());
});
afterAll(async () => {
	resetKnowledgePorts();
	await t.close();
});

const json = async <T>(res: Response) => (await res.json()) as T;

describe("retrieval", () => {
	it("ranks equally relevant chunks by trust: human > code > crawl > agent", async () => {
		const site = await t.createSite();
		const scope = t.db.forSite(site.id);
		const text = "The Pro plan costs 9 dollars per month and includes unlimited posts.";
		await scope.kbChunks.create({ source: "crawl", text, sourceRef: "https://acme.test/pricing" });
		await addAgentLearning(scope, text, "writer");
		await scope.kbChunks.create({ source: "code", text, sourceRef: "src/pricing.ts" });
		await scope.kbChunks.create({ source: "human", text, sourceRef: "note" });
		await scope.kbChunks.create({ source: "crawl", text: "Our office dog is called Biscuit and loves long walks in the park.", sourceRef: "https://acme.test/team" });

		const ranked = await retrieve(scope, "How much does the Pro plan cost per month?", { k: 4 });
		expect(ranked.map((c) => c.source)).toEqual(["human", "code", "crawl", "agent"]);
		expect(ranked.every((c, i) => i === 0 || ranked[i - 1]!.score >= c.score)).toBe(true);
	});

	it("never returns agent learnings as evidence", async () => {
		const site = await t.createSite();
		const scope = t.db.forSite(site.id);
		await addAgentLearning(scope, "Readers love the Pro plan because it is cheap.");
		await scope.kbChunks.create({ source: "agent", text: "The Pro plan is the cheapest plan on the market.", evidential: true });
		await scope.kbChunks.create({ source: "crawl", text: "The Pro plan costs 9 dollars per month.", sourceRef: "https://acme.test/pricing" });

		const evidence = await retrieve(scope, "Pro plan price", { k: 10, evidenceOnly: true });
		expect(evidence.map((c) => c.source)).toEqual(["crawl"]);
		const all = await retrieve(scope, "Pro plan price", { k: 10 });
		expect(all.filter((c) => c.source === "agent")).toHaveLength(2);
		expect(all.filter((c) => c.source === "agent").every((c) => c.evidential === false)).toBe(true);
	});

	it("keeps each site's knowledge to itself", async () => {
		const a = await t.createSite();
		const b = await t.createSite();
		await t.db.forSite(a.id).kbChunks.create({ source: "human", text: "Site A secret launch date is in March." });
		expect(await retrieve(t.db.forSite(b.id), "launch date", { k: 5 })).toEqual([]);
	});

	it("scores near-duplicate text as more similar than unrelated text", async () => {
		const site = await t.createSite();
		const [dup, other] = await similarity(t.db.forSite(site.id), "How to price a creator membership in 2026", [
			"How to price a creator membership in 2026: a guide",
			"Best hiking trails near the coast for families",
		]);
		expect(dup!).toBeGreaterThan(0.7);
		expect(dup!).toBeGreaterThan(other!);
	});
});

describe("knowledge API", () => {
	it("adds, lists, searches, edits and deletes operator notes", async () => {
		const site = await t.createSite();
		const base = `/api/sites/${site.id}/knowledge`;
		const created = await t.request(`${base}/notes`, { method: "POST", cookie, body: { title: "Pricing", text: "Pro costs 9 dollars a month, billed monthly." } });
		expect(created.status).toBe(201);
		const { chunk } = await json<ChunkResponse>(created);
		expect(chunk).toMatchObject({ source: "human", sourceRef: "note", evidential: true, embedded: true, meta: { title: "Pricing" } });
		await t.request(`${base}/notes`, { method: "POST", cookie, body: { text: "Payouts happen every Friday." } });
		await t.db.forSite(site.id).kbChunks.create({ source: "crawl", text: "Welcome to Acme, the creator platform.", sourceRef: "https://acme.test/" });

		const all = await json<ChunkListResponse>(await t.request(`${base}/chunks`, { cookie }));
		expect(all.total).toBe(3);
		const human = await json<ChunkListResponse>(await t.request(`${base}/chunks?source=human&limit=1&offset=1`, { cookie }));
		expect(human).toMatchObject({ total: 2 });
		expect(human.chunks).toHaveLength(1);
		const search = await json<ChunkListResponse>(await t.request(`${base}/chunks?q=friday`, { cookie }));
		expect(search.chunks.map((c) => c.text)).toEqual(["Payouts happen every Friday."]);

		const edited = await t.request(`${base}/notes/${chunk.id}`, { method: "PATCH", cookie, body: { text: "Pro costs 12 dollars a month." } });
		expect((await json<ChunkResponse>(edited)).chunk).toMatchObject({ text: "Pro costs 12 dollars a month.", embedded: true });
		const top = await retrieve(t.db.forSite(site.id), "Pro costs dollars a month", { k: 1 });
		expect(top[0]!.text).toBe("Pro costs 12 dollars a month.");

		const crawled = all.chunks.find((c) => c.source === "crawl")!;
		expect((await t.request(`${base}/notes/${crawled.id}`, { method: "PATCH", cookie, body: { text: "x" } })).status).toBe(400);
		expect((await t.request(`${base}/notes/${chunk.id}`, { method: "DELETE", cookie, body: {} })).status).toBe(200);
		expect((await t.request(`${base}/chunks/${crawled.id}`, { method: "DELETE", cookie, body: {} })).status).toBe(200);
		const left = await json<ChunkListResponse>(await t.request(`${base}/chunks`, { cookie }));
		expect(left.chunks.map((c) => c.text)).toEqual(["Payouts happen every Friday."]);

		const { entries } = await json<{ entries: { action: string }[] }>(await t.request(`/api/sites/${site.id}/audit`, { cookie }));
		expect(entries.map((e) => e.action)).toEqual(expect.arrayContaining(["knowledge.note-added", "knowledge.note-edited", "knowledge.note-deleted", "knowledge.chunk-deleted"]));
	});

	it("needs a session and keeps sites apart", async () => {
		const a = await t.createSite();
		const b = await t.createSite();
		expect((await t.request(`/api/sites/${a.id}/knowledge/chunks`)).status).toBe(401);
		const { chunk } = await json<ChunkResponse>(await t.request(`/api/sites/${a.id}/knowledge/notes`, { method: "POST", cookie, body: { text: "A only" } }));
		expect((await t.request(`/api/sites/${b.id}/knowledge/notes/${chunk.id}`, { method: "DELETE", cookie, body: {} })).status).toBe(404);
	});

	it("drafts, edits and approves the brand pack; approved facts become human chunks and suggestions are only offered", async () => {
		const site = await t.createSite({ forbiddenClaims: ["guaranteed income"] });
		const base = `/api/sites/${site.id}/knowledge`;
		await t.db.forSite(site.id).kbChunks.create({ source: "crawl", text: "Acme is a membership platform for creators.", sourceRef: "https://acme.test/" });
		await t.db.forSite(site.id).kbChunks.create({ source: "code", text: "The Pro plan costs 9 dollars per month.", sourceRef: "src/pricing.ts" });
		expect(await json(await t.request(`${base}/brand-pack`, { cookie }))).toEqual({ brandPack: null });

		t.model.script("brand-pack", {
			positioning: "Acme is the membership platform for independent creators.",
			audience: ["Independent creators", "Coaches"],
			competitors: [{ name: "Patreon", note: "Acme has lower fees" }],
			voice: { tone: ["warm", "direct"], do: ["Use numbers"], dont: ["Overpromise"] },
			approvedClaims: [{ claim: "The Pro plan costs 9 dollars per month.", sources: ["S1"] }],
			suggestedForbiddenClaims: ["guaranteed income", "get rich quick"],
			suggestedForbiddenTopics: ["tax advice"],
		});
		const { run } = await t.runJob({ name: "brand-pack", siteId: site.id, idempotencyKey: "draft-1" });
		expect(run.status).toBe("succeeded");
		const draft = (await json<{ brandPack: BrandPack }>(await t.request(`${base}/brand-pack`, { cookie }))).brandPack;
		expect(draft).toMatchObject({ status: "draft", runId: run.id, content: { approvedClaims: [{ claim: "The Pro plan costs 9 dollars per month.", sources: ["src/pricing.ts"] }] } });

		const content = { ...draft.content, approvedClaims: [...draft.content.approvedClaims, { claim: "Payouts are weekly.", sources: ["note"] }] };
		const put = await t.request(`${base}/brand-pack`, { method: "PUT", cookie, body: { content } });
		expect((await json<{ brandPack: BrandPack }>(put)).brandPack).toMatchObject({ status: "draft", runId: null });

		const approve = async () => json<BrandPackApproveResponse>(await t.request(`${base}/brand-pack/approve`, { method: "POST", cookie, body: {} }));
		const res = await approve();
		expect(res.brandPack).toMatchObject({ status: "approved" });
		expect(res.offered).toEqual({ forbiddenClaims: ["get rich quick"], forbiddenTopics: ["tax advice"] });
		await approve(); // approving again replaces, never duplicates

		const human = await t.db.forSite(site.id).kbChunks.search({ source: "human" });
		expect(human.total).toBe(res.chunksWritten);
		expect(human.chunks.map((c) => c.text)).toEqual(expect.arrayContaining(["The Pro plan costs 9 dollars per month.", "Payouts are weekly."]));
		expect(human.chunks.every((c) => c.sourceRef === "brand-pack" && c.embedded)).toBe(true);
		// Offered, not applied.
		const profile = (await json<{ site: Site }>(await t.request(`/api/sites/${site.id}`, { cookie }))).site.profile;
		expect(profile.forbiddenClaims).toEqual(["guaranteed income"]);
		expect(profile.forbiddenTopics).toEqual([]);

		// The approved claim now outranks the identical code chunk it came from.
		const top = await retrieve(t.db.forSite(site.id), "Pro plan price per month", { k: 1, evidenceOnly: true });
		expect(top[0]!.source).toBe("human");
	});

	it("onboards a new site from its URL: crawl, then the brand pack draft", async () => {
		const domain = `onboard-${Date.now()}.example.com`;
		const page = `<html><head><title>Onboard Co</title></head><body><main><h1>Onboard Co</h1><p>${"Onboard Co helps teams plan their week with shared calendars and reminders. ".repeat(6)}</p></main></body></html>`;
		// A fake network: only this site's pages exist.
		configureKnowledge({
			fetch: (async (input: string | URL | Request) => {
				const url = new URL(typeof input === "string" ? input : input instanceof URL ? input : input.url);
				if (url.hostname !== domain) throw new Error(`unexpected fetch ${url}`);
				if (url.pathname === "/") return new Response(page, { headers: { "content-type": "text/html" } });
				return new Response("not found", { status: 404 });
			}) as typeof fetch,
		});
		t.model.script("brand-pack", {
			positioning: "Onboard Co helps teams plan their week.",
			audience: ["Small teams"],
			competitors: [],
			voice: { tone: ["calm"], do: [], dont: [] },
			approvedClaims: [{ claim: "Onboard Co offers shared calendars.", sources: ["S1"] }],
			suggestedForbiddenClaims: [],
			suggestedForbiddenTopics: [],
		});
		try {
			const res = await t.request("/api/sites", { method: "POST", cookie, body: { profile: { name: "Onboard Co", domain }, onboard: true } });
			expect(res.status).toBe(201);
			const { site } = await json<{ site: Site }>(res);
			const status = await json<KnowledgeStatusResponse>(await t.request(`/api/sites/${site.id}/knowledge/status`, { cookie }));
			expect(status).toMatchObject({ counts: { crawl: 1, human: 0, code: 0, agent: 0 }, brandPack: "draft", setupBlockers: [], pendingEmbeddings: 0 });
			expect(status.lastCrawl).toMatchObject({ status: "succeeded" });
			expect(status.lastBrandPack).toMatchObject({ status: "succeeded" });
		} finally {
			resetKnowledgePorts();
		}
	});
});
