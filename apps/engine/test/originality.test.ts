/**
 * The originality gate at the job-runner seam. A fixture embedder (through the
 * real Similarity port) puts a topical neighbour and a reworded duplicate at
 * the same cosine, 0.93, as bge-small did for real BeMe posts (a neighbour at
 * 0.947, paraphrased duplicates from 0.932): similarity alone cannot tell them
 * apart, so the outcome rests on the intent check (scripted model). Identical
 * text is a near copy and fails without it. Calibration: docs/originality.md.
 */
import type { DraftInput, PostDetail, RunResponse, Site, SiteProfileInput } from "@aeo/contracts";
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { configureKnowledge, EMBEDDING_DIMENSIONS, resetKnowledgePorts, type Embedder } from "../src/knowledge/index.ts";
import { createTestEngine, type TestEngine } from "./harness.ts";

const EXISTING = "Which AI chatbot is best for creators?";
const NEIGHBOUR = "Can creators use an AI chatbot to write their messages?";
const DUPLICATE = "What is the best chatbot for creators to use?";
const SIM = 0.93;

/** Unit vectors keyed by the text's first line (a draft's title): cos(existing, neighbour) = cos(existing, duplicate) = SIM. */
const fixtureEmbedder: Embedder = {
	id: "fixture:originality",
	dimensions: EMBEDDING_DIMENSIONS,
	async embed(texts) {
		const off = Math.sqrt(1 - SIM * SIM);
		const axis = (i: number, x = 1) => Object.assign(new Array<number>(EMBEDDING_DIMENSIONS).fill(0), { [i]: x });
		const add = (a: number[], b: number[]) => a.map((v, i) => v + b[i]!);
		return texts.map((t) => {
			const title = t.split("\n")[0];
			if (title === EXISTING) return axis(0);
			if (title === NEIGHBOUR) return add(axis(0, SIM), axis(1, off));
			if (title === DUPLICATE) return add(axis(0, SIM), axis(2, off));
			return axis(3);
		});
	},
};

let t: TestEngine;
beforeAll(async () => {
	configureKnowledge({ embedder: fixtureEmbedder });
	t = await createTestEngine();
});
afterAll(async () => {
	await t.close();
	resetKnowledgePorts();
});

const ANSWER_45 =
	"Yes. Pick a chatbot that writes in your voice, lets you approve each reply before it is sent and only offers paid content at prices you set. Start with review mode for a week, read what it drafts, then let it answer routine messages on its own.";

interface World {
	site: Site;
	chunks: string[];
	cta: string[];
}

async function world(profile: Partial<SiteProfileInput> = {}): Promise<World> {
	const domain = `orig-${randomUUID().slice(0, 8)}.example`;
	const cta = [`https://${domain}/signup`, `https://${domain}/pricing`, `https://${domain}/features`];
	const site = await t.createSite({
		domain,
		paused: false,
		dailyCap: 5,
		monthlyBudgetUsd: 50,
		callsToAction: [
			{ label: "Sign up", url: cta[0]!, placement: "end" },
			{ label: "Pricing", url: cta[1]!, placement: "inline" },
			{ label: "Features", url: cta[2]!, placement: "top" },
		],
		...profile,
	});
	const scope = t.db.forSite(site.id);
	const chunks = [];
	for (const text of ["Replies can be reviewed before they are sent.", "Prices for paid content are set by the creator."]) {
		chunks.push((await scope.kbChunks.create({ source: "human", text })).id);
	}
	return { site, chunks, cta };
}

function draft(w: World, title: string): DraftInput {
	return {
		template: "answer",
		slug: title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, ""),
		title,
		meta: { description: "A short, practical answer for creators." },
		answer: ANSWER_45,
		sections: [{ heading: "How it works", blocks: [{ type: "paragraph", text: "The chatbot drafts, you approve." }] }],
		faq: [{ question: "Do I set the prices?", answer: "Yes, always." }],
		links: { internal: w.cta.map((href, i) => ({ href, anchor: `Link ${i}` })), outbound: [] },
		claims: [
			{ text: "Replies can be reviewed before sending.", chunkIds: [w.chunks[0]!] },
			{ text: "Creators set the prices.", chunkIds: [w.chunks[1]!] },
		],
		jsonLdTypes: ["Article", "FAQPage"],
	};
}

let keyN = 0;

/** Approve `title` as a keyword, script a passing run that writes it, and run write → check-and-publish. */
async function writePost(w: World, title: string, intent?: { duplicate: boolean }) {
	const scope = t.db.forSite(w.site.id);
	const kw = await scope.keywords.create({ question: title, template: "answer" });
	await scope.keywords.approve(kw.id, new Date());
	t.model.reset();
	t.model.script("briefer", { workingTitle: title, outline: [{ heading: "How it works", points: ["approve replies"] }], targetLinks: [], evidenceChunkIds: w.chunks });
	t.model.script("writer", draft(w, title) as unknown as Record<string, unknown>);
	t.model.script("fact-checker", { results: [0, 1].map((claim) => ({ claim, entailed: true, note: "stated" })) });
	t.model.script("rules-checker", { violations: [] });
	t.model.script("reviewer", { score: 9, criteria: [], summary: "ready" });
	if (intent) t.model.script("originality-checker", { results: [{ post: 0, duplicate: intent.duplicate, reason: intent.duplicate ? "same question reworded" : "a different question on the same topic" }] });
	const { run } = await t.runJob({ name: "write", siteId: w.site.id, input: {}, idempotencyKey: `orig-${keyN++}` });
	expect(run.status).toBe("succeeded");
	const posts = await scope.posts.list();
	return posts.find((p) => p.title === title)!;
}

let cookie: string | null = null;
async function detail(site: Site, postId: string): Promise<PostDetail> {
	cookie ??= (await t.login()).cookie;
	const res = await t.request(`/api/sites/${site.id}/posts/${postId}`, { cookie });
	expect(res.status).toBe(200);
	return (await res.json()) as PostDetail;
}

describe("originality gate: duplicates fail, topical neighbours pass", () => {
	it("a neighbour (a different question in the same niche) is published", async () => {
		const w = await world();
		expect((await writePost(w, EXISTING)).state).toBe("published");
		const post = await writePost(w, NEIGHBOUR, { duplicate: false });
		expect(post.state).toBe("published");
		expect((await detail(w.site, post.id)).failing).toEqual([]);
		expect((await t.store.list(w.site)).map((p) => p.slug).sort()).toEqual([draft(w, NEIGHBOUR).slug, draft(w, EXISTING).slug].sort());
	});

	it("a duplicate (the same question reworded) is held with the post it duplicates", async () => {
		const w = await world();
		const existing = await writePost(w, EXISTING);
		const post = await writePost(w, DUPLICATE, { duplicate: true });
		expect(post.state).toBe("held");
		const f = (await detail(w.site, post.id)).failing;
		expect(f.map((x) => x.gate)).toEqual(["original"]);
		expect(f[0]!.reasons).toEqual([expect.objectContaining({ code: "duplicate_intent", detail: expect.objectContaining({ postId: existing.id, slug: existing.slug, similarity: SIM }) })]);
		expect((await t.store.list(w.site)).map((p) => p.slug)).toEqual([existing.slug]);
	});

	it("a near copy is held without an intent check", async () => {
		const w = await world();
		const existing = await writePost(w, EXISTING);
		// Same text under another keyword: no originality-checker reply is scripted, so a model call would fail the run.
		const scope = t.db.forSite(w.site.id);
		const kw = await scope.keywords.create({ question: "best chatbot for creators", template: "answer" });
		await scope.keywords.approve(kw.id, new Date());
		t.model.script("writer", { ...draft(w, EXISTING), slug: "best-chatbot-copy" } as unknown as Record<string, unknown>);
		const { run } = await t.runJob({ name: "write", siteId: w.site.id, input: {}, idempotencyKey: `orig-${keyN++}` });
		expect(run.status).toBe("succeeded");
		const copy = (await scope.posts.list()).find((p) => p.slug === "best-chatbot-copy")!;
		expect(copy.state).toBe("held");
		const f = (await detail(w.site, copy.id)).failing;
		expect(f.map((x) => x.gate)).toEqual(["original"]);
		expect(f[0]!.reasons).toEqual([expect.objectContaining({ code: "too_similar", detail: expect.objectContaining({ postId: existing.id, similarity: 1 }) })]);
	});

	it("with the intent check off in the site profile, every post above the threshold is held", async () => {
		const w = await world({ gates: { originalIntentCheck: false } });
		await writePost(w, EXISTING);
		const post = await writePost(w, NEIGHBOUR);
		expect(post.state).toBe("held");
		expect((await detail(w.site, post.id)).failing[0]!.reasons).toEqual([expect.objectContaining({ code: "too_similar" })]);
	});

	it("an operator can release a post the intent check held", async () => {
		const w = await world();
		await writePost(w, EXISTING);
		const post = await writePost(w, DUPLICATE, { duplicate: true });
		expect(post.state).toBe("held");
		const rel = await t.request(`/api/sites/${w.site.id}/posts/${post.id}/release`, { method: "POST", body: {}, cookie: cookie ?? (cookie = (await t.login()).cookie) });
		expect(rel.status).toBe(202);
		expect(((await rel.json()) as RunResponse).run.output).toMatchObject({ released: true });
		expect((await t.db.forSite(w.site.id).posts.get(post.id)).state).toBe("published");
	});
});
