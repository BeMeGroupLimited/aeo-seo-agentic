/**
 * Knowledge and posts for the admin dev seed (seed-dev.ts). Everything comes
 * from files other runs left on disk: a drafted brand pack, and live smoke
 * runs whose drafts were held by real gate results. Dev databases only.
 */
import { DraftSchema, type BrandPackContent, type Draft, type GateName, type Site } from "@aeo/contracts";
import type { SiteScope } from "../../engine/src/db/scoped.ts";

type RunResult = { status: "succeeded" | "failed" | "refused"; output?: unknown; error?: string; errorCode?: string };
type Usage = { in: number; out: number; web: number; usd: number };
export type SeedRun = (job: string, key: string, hoursAgo: number, minutes: number, result: RunResult, usage?: Usage) => Promise<{ id: string }>;
type At = (hoursAgo: number) => Date;

interface Smoke {
	post: { title: string; slug: string; checks: { gate: GateName; pass: boolean; reasons: unknown[] }[] };
	draft: unknown;
	checkAndPublish: { costUsd: number };
	"brand-pack": { costUsd: number; output: unknown };
	"code-read": { costUsd: number; output: unknown };
	crawl: { output: { rendered?: string[] } };
}

const usd = (n: number): Usage => ({ in: Math.round(n * 120_000), out: Math.round(n * 30_000), web: 0, usd: n });

export async function seedKnowledge(scope: SiteScope, file: { brandPack: { content: BrandPackContent } }, at: At, seedRun: SeedRun) {
	if ((await scope.brandPack.get()) !== null) return { skipped: "brand pack exists" };
	const content = file.brandPack.content;
	const crawl = await seedRun("crawl", "seed-crawl-2", 52, 4, { status: "succeeded", output: { pagesStored: 20, chunks: 69 } });
	const code = await seedRun("code-read", "seed-code-read-1", 51, 6, { status: "succeeded", output: { facts: 108, filesSent: 46 } }, usd(0.321562));
	const pack = await seedRun("brand-pack", "seed-brand-pack-1", 50.5, 2, { status: "succeeded", output: { claims: content.approvedClaims.length, status: "draft" } }, usd(0.109482));
	await seedRun("knowledge-embed", "seed-embed-1", 50.4, 1, { status: "succeeded", output: { embedded: 187 } });

	let chunks = 0;
	for (const c of content.approvedClaims) {
		const urls = c.sources.filter((s) => /^https?:\/\//.test(s));
		const files = c.sources.filter((s) => !/^https?:\/\//.test(s)).flatMap((s) => s.split(",").map((x) => x.trim()));
		if (files.length) {
			await scope.kbChunks.create({ source: "code", text: c.claim, sourceRef: files.join(", "), meta: { kind: "fact", files }, fetchedAt: at(51) });
			chunks++;
		}
		for (const url of urls) {
			await scope.kbChunks.create({ source: "crawl", text: c.claim, sourceRef: url, meta: { title: new URL(url).pathname }, fetchedAt: at(52) });
			chunks++;
		}
	}
	// Operator notes: the brand pack's own do and don't lines, as an operator would type them.
	for (const text of [...content.voice.dont.slice(0, 3), content.voice.do[2]].filter(Boolean)) {
		await scope.kbChunks.create({ source: "human", text: text!, sourceRef: "note", meta: { title: null, author: "operator:dev@localhost.test" } });
		chunks++;
	}
	await scope.brandPack.putDraft(content, pack.id, at(50.5));
	return { chunks, runs: [crawl.id, code.id, pack.id].length };
}

function slugify(s: string) {
	return s
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, "-")
		.replace(/^-+|-+$/g, "")
		.slice(0, 60);
}

/** A short answer post built from the brand pack's sourced claims (no invented facts). */
function claimsDraft(site: Site, title: string, claims: string[], answer: string): Draft {
	return DraftSchema.parse({
		template: "answer",
		slug: slugify(title),
		title,
		meta: { description: answer.slice(0, 300) },
		answer,
		sections: [
			{ heading: "What to know", blocks: claims.slice(0, 2).map((text) => ({ type: "paragraph", text })) },
			{ heading: "In detail", blocks: [{ type: "list", ordered: false, items: claims.slice(2) }] },
		],
		faq: [],
		claims: claims.map((text) => ({ text, chunkIds: [] })),
		links: { internal: [{ href: `${site.profile.path}`, anchor: "More from the blog" }], outbound: [] },
		cta: null,
	});
}

export async function seedPosts(scope: SiteScope, site: Site, smokes: Smoke[], at: At, seedRun: SeedRun) {
	if ((await scope.posts.list({ limit: 1 })).length) return { skipped: "posts exist" };
	const pack = await scope.brandPack.get();
	const claims = pack?.content.approvedClaims.map((c) => c.claim) ?? [];
	const positioning = pack?.content.positioning ?? "";
	const writer = "job:write";
	let made = 0;

	// Held: the live smoke drafts with the gate results they really got.
	for (const [i, s] of smokes.entries()) {
		const draft = DraftSchema.parse(s.draft);
		const write = await seedRun("write", `seed-write-held-${i}`, 30 - i * 6, 3, { status: "succeeded", output: { slug: draft.slug } }, usd(0.11));
		const check = await seedRun("check-and-publish", `seed-check-held-${i}`, 29.9 - i * 6, 1, { status: "succeeded", output: { held: 1 } }, usd(s.checkAndPublish.costUsd));
		const p = await scope.posts.create({ state: "approved", slug: draft.slug, title: draft.title, content: { draft }, actor: writer, runId: write.id });
		await scope.posts.transition(p.id, "briefed", { actor: writer, runId: write.id });
		await scope.posts.transition(p.id, "drafted", { actor: writer, runId: write.id });
		const failed = s.post.checks.filter((c) => !c.pass).map((c) => c.gate);
		await scope.posts.transition(p.id, "held", { actor: "job:check-and-publish", runId: check.id, reason: `failed: ${failed.join(", ")}` });
		for (const c of s.post.checks) await scope.checks.record({ postId: p.id, gate: c.gate, pass: c.pass, reasons: c.reasons, runId: check.id });
		made++;
	}

	// Live, unpublished and dropped: short posts built from the brand pack's sourced claims.
	const answer = positioning.split(". ").slice(0, 2).join(". ").replace(/\.?$/, ".");
	const made2: { title: string; end: "published" | "unpublished" | "dropped"; hours: number; take: [number, number] }[] = [
		{ title: "BeMe plans and pricing for creators", end: "published", hours: 70, take: [0, 4] },
		{ title: "What the BeMe Agent does for creator agencies", end: "published", hours: 46, take: [4, 8] },
		{ title: "How BeMe credits and commission work", end: "unpublished", hours: 90, take: [1, 5] },
		{ title: "BeMe on Telegram: what is live today", end: "dropped", hours: 20, take: [6, 10] },
	];
	for (const [i, m] of made2.entries()) {
		const draft = claimsDraft(site, m.title, claims.slice(m.take[0], m.take[1]), answer);
		const write = await seedRun("write", `seed-write-${i}`, m.hours, 2, { status: "succeeded", output: { slug: draft.slug } }, usd(0.06));
		const p = await scope.posts.create({ state: "approved", slug: draft.slug, title: draft.title, content: { draft }, actor: writer, runId: write.id });
		await scope.posts.transition(p.id, "briefed", { actor: writer, runId: write.id });
		await scope.posts.transition(p.id, "drafted", { actor: writer, runId: write.id });
		if (m.end === "dropped") {
			const check = await seedRun("check-and-publish", `seed-check-${i}`, m.hours - 0.1, 1, { status: "succeeded" }, usd(0.04));
			await scope.posts.transition(p.id, "held", { actor: "job:check-and-publish", runId: check.id, reason: "failed: original" });
			await scope.checks.record({
				postId: p.id,
				gate: "original",
				pass: false,
				reasons: [{ code: "too_similar", message: "too close to an existing post (0.93 ≥ 0.88)", detail: { slug: slugify(made2[0]!.title), similarity: 0.93 } }],
				runId: check.id,
			});
			await scope.posts.transition(p.id, "dropped", { actor: "operator:dev@localhost.test", reason: "dropped by operator" });
		} else {
			const check = await seedRun("check-and-publish", `seed-check-${i}`, m.hours - 0.1, 1, { status: "succeeded", output: { published: 1 } }, usd(0.04));
			await scope.posts.transition(p.id, "checked", { actor: "job:check-and-publish", runId: check.id });
			for (const gate of ["facts", "rules", "original", "structure", "review"] as const) {
				await scope.checks.record({ postId: p.id, gate, pass: true, reasons: [], runId: check.id });
			}
			const url = `https://${site.profile.domain}${site.profile.path}/${draft.slug}`;
			await scope.posts.transition(p.id, "published", { actor: "job:check-and-publish", runId: check.id, patch: { storeId: `seed-${i}`, url, publishedAt: at(m.hours - 0.2) } });
			if (m.end === "unpublished") {
				const un = await seedRun("unpublish", `seed-unpublish-${i}`, m.hours - 30, 0.2, { status: "succeeded" });
				await scope.posts.transition(p.id, "unpublished", { actor: "operator:dev@localhost.test", runId: un.id, patch: { url: null } });
			}
		}
		made++;
	}

	// In progress: one approved, one briefed, one drafted.
	for (const [i, [state, title]] of ([
		["approved", "Is Instagram DM automation against Instagram's rules?"],
		["briefed", "How much data is needed to create an AI twin?"],
		["drafted", "Can you actually make money on Telegram as a creator?"],
	] as const).entries()) {
		const p = await scope.posts.create({ state: "approved", title, slug: slugify(title), actor: writer });
		if (state !== "approved") await scope.posts.transition(p.id, "briefed", { actor: writer });
		if (state === "drafted") await scope.posts.transition(p.id, "drafted", { actor: writer });
		void i;
		made++;
	}

	// A release that could not reach the blog (no store in dev), and today's spend.
	await seedRun("release", "seed-release-1", 3, 0.1, { status: "failed", error: "EmDash for bemeapp-ai is unreachable: fetch failed", errorCode: "store_unavailable" });
	return { posts: made };
}
