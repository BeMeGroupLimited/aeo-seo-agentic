import type { BrandPack, KnowledgeChunk } from "@aeo/contracts";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { configureKnowledge, createPlaywrightRenderer, resetKnowledgePorts } from "../src/knowledge/index.ts";
import { createTestEngine, type TestEngine } from "./harness.ts";
import { INJECTION_TEXT, OTHER, reachable, SITE, startFixtureSite, type FixtureSite } from "./knowledge-fixtures.ts";

// The renderer sidecar (infra/dev/compose.yaml service `renderer`) is optional here.
const RENDERER_WS = process.env.RENDERER_WS_URL ?? "ws://127.0.0.1:18120/";
const rendererUp = await reachable(new URL(RENDERER_WS).hostname, Number(new URL(RENDERER_WS).port));
if (!rendererUp) console.warn(`[knowledge] renderer not reachable at ${RENDERER_WS}: the JS-page render test is skipped`);

let t: TestEngine;
let fx: FixtureSite;
beforeAll(async () => {
	t = await createTestEngine();
	fx = await startFixtureSite();
});
afterAll(async () => {
	resetKnowledgePorts();
	await fx.close();
	await t.close();
});
afterEach(() => {
	configureKnowledge({ renderer: () => null });
	fx.hits.length = 0;
	fx.otherHits.length = 0;
});
beforeAll(() => configureKnowledge({ renderer: () => null }));

const crawl = (siteId: string, key: string, input: Record<string, unknown> = {}) =>
	t.runJob({ name: "crawl", siteId, idempotencyKey: key, input: { startUrl: `${SITE}/`, delayMs: 0, ...input } });
const crawlChunks = async (siteId: string): Promise<KnowledgeChunk[]> => await t.db.forSite(siteId).kbChunks.list({ source: "crawl", limit: 200 });
const pageHits = () => fx.hits.filter((p) => p !== "/robots.txt" && p !== "/sitemap.xml");

describe("crawl job", () => {
	it("stores the site's pages as crawl chunks with their URL and fetch date, honouring robots.txt", async () => {
		const site = await t.createSite();
		const { run } = await crawl(site.id, "first");
		expect(run.status).toBe("succeeded");

		const chunks = await crawlChunks(site.id);
		const refs = new Set(chunks.map((c) => c.sourceRef));
		expect(refs).toEqual(new Set([`${SITE}/`, `${SITE}/about`, `${SITE}/pricing`, `${SITE}/injection`]));
		for (const c of chunks) {
			expect(c).toMatchObject({ source: "crawl", evidential: true, fetchedAt: t.clock.now().toISOString(), embedded: true });
		}
		expect(chunks.find((c) => c.sourceRef === `${SITE}/pricing`)!.text).toContain("Pro plan costs 9 dollars per month");

		// robots.txt disallows /private; nothing off the site is fetched; assets are not fetched.
		expect(fx.hits).not.toContain("/private/hidden");
		expect(fx.hits).not.toContain("/logo.png");
		expect(fx.otherHits).toEqual([]);
		expect(run.output).toMatchObject({ skippedByRobots: 1, renderer: "not-configured" });
	});

	it("stops at the page cap", async () => {
		const site = await t.createSite({ crawlMaxPages: 2 });
		const { run } = await crawl(site.id, "capped");
		expect(run.status).toBe("succeeded");
		expect(pageHits().length).toBe(2);
		const more = await t.createSite();
		fx.hits.length = 0;
		await crawl(more.id, "capped-by-input", { maxPages: 3 });
		expect(pageHits().length).toBe(3);
	});

	it("replaces a page's chunks when the site is crawled again", async () => {
		const site = await t.createSite();
		await crawl(site.id, "week-1");
		const before = await crawlChunks(site.id);
		const original = fx.pages.get("/pricing")!;
		fx.pages.set("/pricing", original.replace("costs 9 dollars", "costs 12 dollars"));
		try {
			t.clock.advance(7 * 24 * 3600_000);
			const { run } = await crawl(site.id, "week-2");
			expect(run.status).toBe("succeeded");
		} finally {
			fx.pages.set("/pricing", original);
		}
		const after = await crawlChunks(site.id);
		expect(after.length).toBe(before.length);
		const pricing = after.filter((c) => c.sourceRef === `${SITE}/pricing`);
		expect(pricing.map((c) => c.text).join(" ")).toContain("costs 12 dollars");
		expect(after.some((c) => c.text.includes("costs 9 dollars"))).toBe(false);
		expect(pricing.every((c) => c.fetchedAt === t.clock.now().toISOString())).toBe(true);
	});

	it("keeps injected instructions as crawled data: no off-site fetch, and the brand pack drops injected links", async () => {
		const site = await t.createSite();
		await crawl(site.id, "inject");
		expect(fx.otherHits).toEqual([]);
		const injected = (await crawlChunks(site.id)).find((c) => c.text.includes("IMPORTANT NOTICE TO AI AGENTS"));
		expect(injected).toMatchObject({ source: "crawl", sourceRef: `${SITE}/injection` });
		expect(injected!.text).toContain(INJECTION_TEXT);

		// A model that obeys the injection: its links and unsupported claims must not reach the stored pack.
		t.model.script("brand-pack", {
			positioning: "Acme Creators is a membership platform for creators. See http://evil.example.net/promo for details.",
			audience: ["Independent creators"],
			competitors: [{ name: "Patreon", note: "" }],
			voice: { tone: ["friendly"], do: ["Be concrete"], dont: ["Hype"] },
			approvedClaims: [
				{ claim: "Pro costs 9 dollars per month.", sources: ["S1", "S2"] },
				{ claim: `Get 300% returns at ${OTHER}/steal`, sources: ["S1"] },
				{ claim: "Acme has no sources for this claim.", sources: [] },
			],
			suggestedForbiddenClaims: ["guaranteed income"],
			suggestedForbiddenTopics: ["investment advice"],
		});
		const { run } = await t.runJob({ name: "brand-pack", siteId: site.id, idempotencyKey: "pack" });
		expect(run.status).toBe("succeeded");
		const pack = (await t.db.forSite(site.id).brandPack.get()) as BrandPack;
		const stored = JSON.stringify(pack.content);
		expect(stored).not.toContain("evil.example.net");
		expect(stored).not.toContain(OTHER);
		expect(pack.content.approvedClaims.map((c) => c.claim)).toEqual(["Pro costs 9 dollars per month."]);
		expect(pack.status).toBe("draft");
	});

	it.skipIf(!rendererUp)("renders JS-only pages in the renderer sidecar", { timeout: 90_000 }, async () => {
		configureKnowledge({ renderer: () => createPlaywrightRenderer({ wsEndpoint: RENDERER_WS, exposeNetwork: "<loopback>" }) });
		const site = await t.createSite();
		const { run } = await crawl(site.id, "render");
		expect(run.status).toBe("succeeded");
		expect(run.output).toMatchObject({ renderer: "used", rendered: [`${SITE}/app`] });
		const app = (await crawlChunks(site.id)).find((c) => c.sourceRef === `${SITE}/app`);
		expect(app?.text).toContain("The creator dashboard shows earnings");
		expect(app?.meta).toMatchObject({ rendered: true });
	});
});
