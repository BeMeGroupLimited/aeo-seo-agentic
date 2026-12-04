/**
 * Content quality at the job-runner seam: the one self-revision inside
 * check-and-publish, the writer's evidence refs and its one lint fix round.
 * Scripted model, in-memory store; assertions on outcomes (states, stored
 * drafts, checks, run output, audit rows, alerts).
 */
import type { DraftInput, Site } from "@aeo/contracts";
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { latestChecks } from "../src/checks/index.ts";
import type { ModelRequest } from "../src/model/port.ts";
import { createTestEngine, type TestEngine } from "./harness.ts";

let t: TestEngine;
beforeAll(async () => {
	t = await createTestEngine();
});
afterAll(() => t.close());

const ANSWER_45 =
	"Habit tracking works best when check-ins are short and daily. Log one small action each day, review a weekly trend, and adjust the goal when it feels too easy or too hard. Small, repeatable wins compound into lasting change without relying on willpower alone.";

interface World {
	site: Site;
	human: string[];
	cta: string[];
}

async function world(budget = 50): Promise<World> {
	const domain = `quality-${randomUUID().slice(0, 8)}.example`;
	const cta = [`https://${domain}/signup`, `https://${domain}/pricing`, `https://${domain}/features`];
	const site = await t.createSite({
		domain,
		paused: false,
		dailyCap: 5,
		monthlyBudgetUsd: budget,
		forbiddenClaims: ["guaranteed results"],
		callsToAction: [
			{ label: "Sign up", url: cta[0]!, placement: "end" },
			{ label: "Pricing", url: cta[1]!, placement: "inline" },
			{ label: "Features", url: cta[2]!, placement: "top" },
		],
	});
	const scope = t.db.forSite(site.id);
	const human: string[] = [];
	for (const text of ["The app logs one habit check-in per day in under ten seconds.", "Weekly trend charts show how often each habit was completed.", "Reminders can be scheduled at any time of day."]) {
		human.push((await scope.kbChunks.create({ source: "human", text })).id);
	}
	const kw = await scope.keywords.create({ question: "how to build a daily habit", template: "answer" });
	await scope.keywords.approve(kw.id, new Date());
	return { site, human, cta };
}

function draft(w: World, over: Partial<DraftInput> = {}): DraftInput {
	return {
		template: "answer",
		slug: "how-to-build-a-daily-habit",
		title: "How to build a daily habit",
		meta: { description: "A short, practical way to build a habit that lasts." },
		answer: ANSWER_45,
		sections: [
			{ heading: "Start small", blocks: [{ type: "paragraph", text: "Pick one action you can finish in a minute." }] },
			{ heading: "Track it", blocks: [{ type: "list", ordered: false, items: ["Log a daily check-in", "Review the weekly trend"] }] },
		],
		faq: [{ question: "What if I miss a day?", answer: "Pick it up the next day; the weekly trend shows the bigger picture." }],
		links: { internal: w.cta.map((href, i) => ({ href, anchor: `Link ${i}` })), outbound: [] },
		claims: [
			{ text: "A check-in takes under ten seconds.", chunkIds: [w.human[0]!] },
			{ text: "Weekly charts show completion.", chunkIds: [w.human[1]!] },
		],
		jsonLdTypes: ["Article", "FAQPage"],
		...over,
	};
}

type Reply = Record<string, unknown> | ((req: ModelRequest) => Record<string, unknown>);

const FIX = 'Add a section "What to do after a missed day".';

/** What a scripted re-review (after the one revision) reports. */
interface ReReviewSpec {
	score: number;
	verdict?: "fixed" | "partly" | "not_fixed";
	newIssues?: { criterion: string; issue: string; kind: "factual_risk" | "rule_breach" | "misleading_claim" | "minor"; why: string }[];
	unsupported?: string[];
}

const isReReview = (req: ModelRequest) => req.system.includes("re-checking a post you reviewed before");
const userText = (req: ModelRequest) => {
	const first = req.messages[0]!.content;
	return typeof first === "string" ? first : JSON.stringify(first);
};

/**
 * Script every agent. `reviews[0]` is the first review; `reviews[1]` the
 * anchored re-review after the revision (a number: fixes "fixed" at 8 or more,
 * else "partly"), or a full spec, or a function of the request.
 */
function script(
	w: World,
	opts: { writer?: Reply | Reply[]; reviser?: Reply; reviews: [number | { score: number; unsupported: string[] }, ...(number | ReReviewSpec | ((req: ModelRequest) => ReReviewSpec))[]] },
) {
	t.model.reset();
	t.model.script("briefer", { workingTitle: "How to build a daily habit", outline: [{ heading: "Start small", points: ["one action"] }], targetLinks: [], evidenceChunkIds: w.human });
	t.model.script("writer", (opts.writer ?? draft(w)) as never);
	if (opts.reviser) t.model.script("reviser", opts.reviser as never);
	t.model.script("fact-checker", { results: Array.from({ length: 20 }, (_, i) => ({ claim: i, entailed: true, note: "stated" })) });
	t.model.script("rules-checker", { violations: [] });
	const [head, ...again] = opts.reviews;
	const first = typeof head === "number" ? head : head.score;
	const firstUnsupported = typeof head === "number" ? undefined : head.unsupported;
	let n = 0;
	t.model.script("reviewer", (req) => {
		if (!isReReview(req)) {
			return {
				score: first,
				criteria: [
					{ name: "direct-answer", score: first, note: "answers in the first sentence" },
					{ name: "usefulness", score: first - 1, note: "add what to do after a missed day" },
				],
				summary: first >= 8 ? "ready" : "close; thin on follow-ups",
				fixes: first >= 8 ? [] : [FIX],
				...(firstUnsupported ? { unsupported: firstUnsupported } : {}),
			};
		}
		const raw = again[Math.min(n++, again.length - 1)]!;
		const spec = typeof raw === "number" ? { score: raw } : typeof raw === "function" ? raw(req) : raw;
		const verdict = spec.verdict ?? (spec.score >= 8 ? "fixed" : "partly");
		return {
			fixChecks: [{ fix: 0, verdict, note: verdict === "fixed" ? "the section is there" : "the section is thin" }],
			criteria: [
				{ name: "direct-answer", score: spec.score, note: "answers in the first sentence" },
				{ name: "usefulness", score: spec.score, note: "covers a missed day" },
			],
			newIssues: spec.newIssues ?? [],
			...(spec.unsupported ? { unsupported: spec.unsupported } : {}),
			score: spec.score,
			summary: spec.score >= 8 ? "ready" : "still short of the bar",
			fixes: verdict === "fixed" ? [] : [FIX],
		};
	});
}

let key = 0;
const write = (site: Site) => t.runJob({ name: "write", siteId: site.id, input: {}, idempotencyKey: `q-${key++}` });

async function onlyPost(site: Site) {
	const posts = await t.db.forSite(site.id).posts.list();
	expect(posts).toHaveLength(1);
	return posts[0]!;
}

async function capRun(site: Site) {
	const runs = await t.db.forSite(site.id).runs.list({ job: "check-and-publish" });
	expect(runs).toHaveLength(1);
	return runs[0]!;
}

const revisedDraft = (w: World) =>
	draft(w, {
		title: "How to build a daily habit that sticks",
		sections: [
			...(draft(w).sections ?? []),
			{ heading: "What to do after a missed day", blocks: [{ type: "paragraph", text: "Log the next check-in as usual; the weekly trend shows whether the habit holds." }] },
		],
	});

describe("self-revision in check-and-publish", () => {
	it("review-only fail → one revision → all five gates again → publishes the revised draft", async () => {
		const w = await world();
		script(w, { reviews: [7, 9], reviser: revisedDraft(w) as never });
		await write(w.site);

		const post = await onlyPost(w.site);
		expect(post.state).toBe("published");
		expect(t.store.get(w.site, post.storeId!)?.draft).toMatchObject({ title: "How to build a daily habit that sticks", slug: "how-to-build-a-daily-habit" });

		const scope = t.db.forSite(w.site.id);
		const checks = await scope.checks.listForPost(post.id);
		for (const gate of ["facts", "rules", "original", "structure", "review"]) expect(checks.filter((c) => c.gate === gate)).toHaveLength(2);
		expect(checks.filter((c) => c.gate === "review").map((c) => c.pass).sort()).toEqual([false, true]);
		expect((await latestChecks(scope, post.id)).every((c) => c.pass)).toBe(true);

		const run = await capRun(w.site);
		expect(run.output).toMatchObject({
			published: true,
			attempts: [
				{ attempt: 1, pass: false, failing: ["review"], reviewScore: 7 },
				{ attempt: 2, pass: true, failing: [], reviewScore: 9 },
			],
			revision: { status: "revised", fromScore: 7, toScore: 9 },
		});
		expect(await scope.audit.list({ action: "post.revised" })).toHaveLength(1);
		expect((await scope.posts.get(post.id)).content.revision).toMatchObject({ previousDraft: { title: "How to build a daily habit" } });
	});

	it("a revision that still fails review is held with the final attempt's reasons, after exactly one revision", async () => {
		const w = await world();
		script(w, { reviews: [7, 7.5], reviser: revisedDraft(w) as never });
		await write(w.site);

		const post = await onlyPost(w.site);
		expect(post.state).toBe("held");
		const scope = t.db.forSite(w.site.id);
		const failing = (await latestChecks(scope, post.id)).filter((c) => !c.pass);
		expect(failing.map((c) => c.gate)).toEqual(["review"]);
		expect(failing[0]!.reasons[0]).toMatchObject({ code: "review_score_low", detail: { score: 7.5, min: 8 } });
		expect(await scope.audit.list({ action: "post.revised" })).toHaveLength(1);
		expect((await capRun(w.site)).output).toMatchObject({ revision: { status: "revised", fromScore: 7, toScore: 7.5 }, attempts: [{ attempt: 1 }, { attempt: 2 }] });

		// Never a second revision: the held post is not re-checked by a re-run.
		const again = await t.runJob({ name: "check-and-publish", siteId: w.site.id, input: { postId: post.id }, idempotencyKey: `again-${post.id}` });
		expect(again.run.output).toMatchObject({ skipped: true, state: "held" });
		expect(await scope.audit.list({ action: "post.revised" })).toHaveLength(1);
	});

	it("does not revise when another gate fails too", async () => {
		const w = await world();
		script(w, { reviews: [7], reviser: revisedDraft(w) as never, writer: draft(w, { links: { internal: [{ href: w.cta[0]!, anchor: "Sign up" }], outbound: [] } }) });
		await write(w.site);

		const post = await onlyPost(w.site);
		expect(post.state).toBe("held");
		const scope = t.db.forSite(w.site.id);
		expect((await latestChecks(scope, post.id)).filter((c) => !c.pass).map((c) => c.gate)).toEqual(["structure", "review"]);
		expect(await scope.audit.list({ action: "post.revised" })).toHaveLength(0);
		expect((await capRun(w.site)).output).toMatchObject({ revision: null, attempts: [{ attempt: 1 }] });
	});

	it("does not revise a review score below the site's reviseMinScore", async () => {
		const w = await world();
		script(w, { reviews: [5], reviser: revisedDraft(w) as never });
		await write(w.site);
		expect((await onlyPost(w.site)).state).toBe("held");
		expect(await t.db.forSite(w.site.id).audit.list({ action: "post.revised" })).toHaveLength(0);
	});

	it("respects the budget stop: no revision once the budget is reached; the post is held with the first attempt's reasons", async () => {
		// Scripted calls cost $0.007 each: briefer, writer, fact-checker, rules-checker and reviewer spend $0.035.
		const w = await world(0.035);
		script(w, { reviews: [7, 9], reviser: revisedDraft(w) as never });
		await write(w.site);

		const post = await onlyPost(w.site);
		expect(post.state).toBe("held");
		const scope = t.db.forSite(w.site.id);
		const run = await capRun(w.site);
		expect(run.status).toBe("succeeded");
		expect(run.output).toMatchObject({ revision: { status: "skipped_budget", fromScore: 7, toScore: null } });
		expect((await latestChecks(scope, post.id)).find((c) => c.gate === "review")!.reasons[0]).toMatchObject({ detail: { score: 7 } });
		expect(await t.store.list(w.site)).toEqual([]);
		expect(await scope.audit.list({ action: "post.revised" })).toHaveLength(0);
		expect((await scope.audit.list({ action: "budget.refused" })).length).toBeGreaterThan(0);
	});
});

describe("the revision converges: better draft kept, anchored re-review", () => {
	const reviewOf = async (site: Site, postId: string) => (await latestChecks(t.db.forSite(site.id), postId)).find((c) => c.gate === "review")!;

	it("a revision that scores lower is not kept: the original draft and its outcome stand", async () => {
		const w = await world();
		const severe = { criterion: "accuracy", issue: "the new section promises a streak reset the app lacks", kind: "factual_risk" as const, why: "no chunk supports it" };
		script(w, { reviews: [7, { score: 6, verdict: "partly", newIssues: [severe] }], reviser: revisedDraft(w) as never });
		await write(w.site);

		const post = await onlyPost(w.site);
		expect(post.state).toBe("held");
		expect(post.title).toBe("How to build a daily habit");
		const scope = t.db.forSite(w.site.id);
		const stored = await scope.posts.get(post.id);
		expect(stored.content.draft).toMatchObject({ title: "How to build a daily habit" });
		expect(stored.content.revision).toMatchObject({ kept: "original", fromScore: 7, toScore: 6, rejectedDraft: { title: "How to build a daily habit that sticks" } });
		// The final checks are the original's: held at its review score, nothing else failing.
		const failing = (await latestChecks(scope, post.id)).filter((c) => !c.pass);
		expect(failing.map((c) => c.gate)).toEqual(["review"]);
		expect(failing[0]!.reasons[0]).toMatchObject({ code: "review_score_low", detail: { score: 7, fixes: [FIX] } });
		expect((await capRun(w.site)).output).toMatchObject({
			attempts: [{ attempt: 1, reviewScore: 7 }, { attempt: 2, reviewScore: 6 }],
			revision: { status: "revised", fromScore: 7, toScore: 6, kept: "original" },
		});
		expect(await scope.audit.list({ action: "post.revision-not-kept" })).toHaveLength(1);
	});

	it("a revision that fails a gate the original passed is not kept, even with a higher review", async () => {
		const w = await world();
		const broken = draft(w, { title: "How to build a daily habit that sticks", links: { internal: [{ href: w.cta[0]!, anchor: "Sign up" }], outbound: [] } });
		script(w, { reviews: [7, 9], reviser: broken as never });
		await write(w.site);

		const post = await onlyPost(w.site);
		expect(post.state).toBe("held");
		expect(post.title).toBe("How to build a daily habit");
		const scope = t.db.forSite(w.site.id);
		expect((await latestChecks(scope, post.id)).filter((c) => !c.pass).map((c) => c.gate)).toEqual(["review"]);
		expect((await scope.posts.get(post.id)).content.revision).toMatchObject({ kept: "original", keptBecause: expect.stringContaining("structure") });
	});

	it("the re-review gets the first review's fixes and the reviser's notes: all fixed at 8 publishes", async () => {
		const w = await world();
		const reviser = { ...revisedDraft(w), fixNotes: [{ fix: 0, status: "done", change: 'Added the section "What to do after a missed day".' }] };
		// Scores 8 only when it was shown the numbered fix and the reviser's note for it; else 5.
		const reReview = (req: ModelRequest): ReReviewSpec => {
			const text = userText(req);
			return text.includes(`[0] ${FIX}`) && text.includes("[0] done: Added the section") ? { score: 8, verdict: "fixed" } : { score: 5, verdict: "not_fixed" };
		};
		script(w, { reviews: [7, reReview], reviser: reviser as never });
		await write(w.site);

		const post = await onlyPost(w.site);
		expect(post.state).toBe("published");
		expect(t.store.get(w.site, post.storeId!)?.draft).toMatchObject({ title: "How to build a daily habit that sticks" });
		const scope = t.db.forSite(w.site.id);
		expect((await scope.posts.get(post.id)).content.revision).toMatchObject({ kept: "revised", fixNotes: [{ fix: 0, status: "done" }] });
		expect((await scope.posts.get(post.id)).content.draft).not.toHaveProperty("fixNotes");
		expect((await capRun(w.site)).output).toMatchObject({ published: true, attempts: [{ reviewScore: 7 }, { pass: true, reviewScore: 8 }] });
	});

	it("a minor new issue does not pull the re-review below the anchored score: all fixes done reaches the bar", async () => {
		const w = await world();
		const minor = { criterion: "tone", issue: "one sentence could be shorter", kind: "minor" as const, why: "style only" };
		script(w, { reviews: [7.2, { score: 7, verdict: "fixed", newIssues: [minor] }], reviser: revisedDraft(w) as never });
		await write(w.site);

		const post = await onlyPost(w.site);
		expect(post.state).toBe("published");
		expect((await capRun(w.site)).output).toMatchObject({ attempts: [{ reviewScore: 7.2 }, { pass: true, reviewScore: 8 }], revision: { kept: "revised", toScore: 8 } });
	});

	it("partly fixed: the score moves halfway to the bar and a minor issue cannot lower it; the revision is kept but held", async () => {
		const w = await world();
		const minor = { criterion: "structure", issue: "a heading could be clearer", kind: "minor" as const, why: "wording" };
		script(w, { reviews: [7, { score: 6.5, verdict: "partly", newIssues: [minor] }], reviser: revisedDraft(w) as never });
		await write(w.site);

		const post = await onlyPost(w.site);
		expect(post.state).toBe("held");
		expect(post.title).toBe("How to build a daily habit that sticks");
		const review = await reviewOf(w.site, post.id);
		expect(review.reasons[0]).toMatchObject({ code: "review_score_low", detail: { score: 7.5, rawScore: 6.5, fixes: [FIX] } });
		expect((await capRun(w.site)).output).toMatchObject({ revision: { fromScore: 7, toScore: 7.5, kept: "revised" } });
	});
});

describe("an accuracy slip is never minor", () => {
	const reviewOf = async (site: Site, postId: string) => (await latestChecks(t.db.forSite(site.id), postId)).find((c) => c.gate === "review")!;
	const SLIP = "The weekly chart also predicts which days you are likely to miss.";

	it("the re-review calls a statement beyond the chunks minor: it still counts as a factual risk, so all fixes done is held, not published", async () => {
		const w = await world();
		// What the live reviewer wrote on 2026-12-04: a "minor" note that the text goes slightly beyond the chunks.
		const slip = { criterion: "usefulness", issue: `"${SLIP}" goes slightly beyond the chunks`, kind: "minor" as const, why: "small overstatement" };
		script(w, { reviews: [7, { score: 8, verdict: "fixed", newIssues: [slip] }], reviser: revisedDraft(w) as never });
		await write(w.site);

		const post = await onlyPost(w.site);
		expect(post.state).toBe("held");
		// Without the rule the anchored floor would make this an 8 and publish it. It scores 6, below the
		// original's 7, so the original draft is kept and stays held.
		expect((await capRun(w.site)).output).toMatchObject({ attempts: [{ reviewScore: 7 }, { pass: false, reviewScore: 6 }], revision: { toScore: 6, kept: "original" } });
		expect((await t.db.forSite(w.site.id).posts.get(post.id)).content.revision).toMatchObject({ notes: { score: 7 } });
		expect(await t.store.list(w.site)).toEqual([]);
	});

	it("the first review lists an unsupported statement: a high average does not publish it, the one revision is asked to remove it", async () => {
		const w = await world();
		let reviserSaw = "";
		const reviser = (req: ModelRequest) => {
			reviserSaw = userText(req);
			return revisedDraft(w);
		};
		// The re-review still finds the statement in the revised post.
		script(w, { reviews: [{ score: 8.5, unsupported: [SLIP] }, { score: 8.5, verdict: "fixed", unsupported: [SLIP] }], reviser: reviser as never });
		await write(w.site);

		const post = await onlyPost(w.site);
		expect(post.state).toBe("held");
		expect(reviserSaw).toContain(SLIP);
		expect((await capRun(w.site)).output).toMatchObject({ attempts: [{ reviewScore: 6 }, { reviewScore: 6 }] });
		const review = await reviewOf(w.site, post.id);
		expect(review.reasons[0]).toMatchObject({ code: "review_score_low", detail: { unsupported: [SLIP] } });
		expect(await t.store.list(w.site)).toEqual([]);
	});

	it("an unsupported statement the revision removed publishes as usual", async () => {
		const w = await world();
		script(w, { reviews: [{ score: 8.5, unsupported: [SLIP] }, { score: 8, verdict: "fixed" }], reviser: revisedDraft(w) as never });
		await write(w.site);
		const post = await onlyPost(w.site);
		expect(post.state).toBe("published");
		expect((await capRun(w.site)).output).toMatchObject({ attempts: [{ reviewScore: 6 }, { pass: true, reviewScore: 8 }] });
	});
});

describe("the writer cites only the evidence it was given", () => {
	/** A writer that cites the refs it finds in its own prompt (what a well-behaved model does). */
	const citesGivenRefs = (w: World, extra: (refs: string[]) => Partial<DraftInput> = () => ({})) => (req: ModelRequest) => {
		const text = JSON.stringify(req.messages);
		const refs = [...new Set([...text.matchAll(/ref: (K\d+)/g)].map((m) => m[1]!))];
		return draft(w, { claims: refs.map((ref) => ({ text: `Statement from ${ref}.`, chunkIds: [ref] })), ...extra(refs) }) as Record<string, unknown>;
	};

	it("a draft that cites the refs it was given passes the facts gate and publishes", async () => {
		const w = await world();
		script(w, { reviews: [9], writer: citesGivenRefs(w) });
		await write(w.site);
		const post = await onlyPost(w.site);
		expect(post.state).toBe("published");
		const facts = (await latestChecks(t.db.forSite(w.site.id), post.id)).find((c) => c.gate === "facts")!;
		expect(facts.pass).toBe(true);
		const stored = t.store.get(w.site, post.storeId!)!.draft;
		expect(stored.claims.flatMap((c) => c.chunkIds).sort()).toEqual([...w.human].sort());
	});

	it("a citation it was not given, a number in no chunk and em dashes get one fix round before the gates", async () => {
		const w = await world();
		const bad = (req: ModelRequest) =>
			citesGivenRefs(w, (refs) => ({
				claims: [...refs.map((ref) => ({ text: `Statement from ${ref}.`, chunkIds: [ref] })), { text: "Most users keep a 90% streak.", chunkIds: ["K99"] }],
				sections: [{ heading: "Start small", blocks: [{ type: "paragraph", text: "Most users keep a 90% streak — really." }] }],
			}))(req);
		script(w, { reviews: [9], writer: [bad, citesGivenRefs(w, () => ({ sections: [{ heading: "Start small", blocks: [{ type: "paragraph", text: "Pick one action — and keep it." }] }] }))] });
		await write(w.site);

		const post = await onlyPost(w.site);
		expect(post.state).toBe("published");
		const scope = t.db.forSite(w.site.id);
		const content = (await scope.posts.get(post.id)).content as { writerFix?: { issues: { code: string }[]; remaining: unknown[]; status: string } };
		expect(content.writerFix?.issues.map((i) => i.code)).toEqual(expect.arrayContaining(["unknown_citation", "number_not_in_evidence"]));
		expect(content.writerFix).toMatchObject({ remaining: [], status: "fixed" });
		const stored = t.store.get(w.site, post.storeId!)!.draft;
		expect(JSON.stringify(stored)).not.toContain("—");
		expect(stored.sections[0]!.blocks[0]).toEqual({ type: "paragraph", text: "Pick one action, and keep it." });
	});

	it("a fact repeated in the answer and the FAQ gets the fix round; the fixed draft publishes", async () => {
		const w = await world();
		const repeated = draft(w, { faq: [{ question: "What if I miss a day?", answer: "Log one small action each day, review a weekly trend, and adjust the goal when it feels too easy." }] });
		script(w, { reviews: [9], writer: [repeated as never, draft(w) as never] });
		await write(w.site);
		const post = await onlyPost(w.site);
		expect(post.state).toBe("published");
		const content = (await t.db.forSite(w.site.id).posts.get(post.id)).content as { writerFix?: { issues: { code: string }[] } };
		expect(content.writerFix?.issues.map((i) => i.code)).toContain("repeated_fact");
		expect(t.store.get(w.site, post.storeId!)!.draft.faq[0]!.answer).toBe("Pick it up the next day; the weekly trend shows the bigger picture.");
	});

	it("an answer that opens with a hedge gets the fix round; the committed answer publishes", async () => {
		const w = await world();
		const hedged = draft(w, { answer: `It depends on how busy your days are. ${ANSWER_45}`.split(" ").slice(0, 58).join(" ") });
		script(w, { reviews: [9], writer: [hedged as never, draft(w) as never] });
		await write(w.site);
		const post = await onlyPost(w.site);
		expect(post.state).toBe("published");
		const content = (await t.db.forSite(w.site.id).posts.get(post.id)).content as { writerFix?: { issues: { code: string }[] } };
		expect(content.writerFix?.issues.map((i) => i.code)).toContain("answer_hedged");
		expect(t.store.get(w.site, post.storeId!)!.draft.answer).toBe(ANSWER_45);
	});

	it("a citation still unknown after the fix round fails the facts gate as an unknown chunk", async () => {
		const w = await world();
		script(w, { reviews: [9], writer: draft(w, { claims: [{ text: "Invented.", chunkIds: ["K42"] }] }) });
		await write(w.site);
		const post = await onlyPost(w.site);
		expect(post.state).toBe("held");
		const facts = (await latestChecks(t.db.forSite(w.site.id), post.id)).find((c) => c.gate === "facts")!;
		expect(facts.reasons.map((r) => r.code)).toEqual(expect.arrayContaining(["chunk_unknown"]));
	});
});
