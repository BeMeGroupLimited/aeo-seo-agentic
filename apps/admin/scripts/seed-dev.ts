/**
 * Dev seed for the admin UI: loads keyword candidates from a live research
 * run's output file into a site, through the engine's repositories, plus a
 * few runs so Overview has history. Dev databases only.
 *
 *   DATABASE_URL=postgres://… node apps/admin/scripts/seed-dev.ts --site bemeapp-ai --file ~/dev/tmp/research-live/run1.out \
 *     [--create] [--brand-pack <brand pack response json>] [--posts <live smoke json>,<live smoke json>]
 *
 * --create makes BeMe's site from apps/site/profiles/beme.json when the slug
 * is missing. --brand-pack loads a drafted brand pack and knowledge chunks
 * built from its sourced claims. --posts loads the drafts, gate results and
 * spend of live smoke runs as held posts, plus posts in every other state.
 * Client data is read from those files by path and never stored in the repo.
 *
 * The file is the research smoke output: a JSON run summary, the top
 * candidates as a JSON array (full score breakdown), then "remaining
 * candidates" lines with only a rank score. Only what the file holds is
 * stored: remaining candidates get no template, intent or AI gap.
 * Running it twice changes nothing.
 */
import type { KeywordIntent, KeywordTemplate, ScoreBreakdown } from "@aeo/contracts";
import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { createPool } from "../../engine/src/db/pool.ts";
import { createDatabase } from "../../engine/src/db/scoped.ts";
import { AI_GAP_WEIGHTS, COMPETITOR_BOOST, FORMULA_VERSION, RANK_WEIGHTS } from "../../engine/src/research/score.ts";
import { SiteProfileSchema } from "@aeo/contracts";
import { bemeProfile } from "../../../infra/mvp/scripts/mvp.ts";
import { seedPosts, seedKnowledge } from "./seed-dev-content.ts";

const { values } = parseArgs({
	options: { site: { type: "string" }, file: { type: "string" }, create: { type: "boolean" }, "brand-pack": { type: "string" }, posts: { type: "string" } },
});
if (!values.site || !values.file || !process.env.DATABASE_URL) {
	console.error("usage: DATABASE_URL=… node apps/admin/scripts/seed-dev.ts --site <slug> --file <research output>");
	process.exit(2);
}
if (process.env.NODE_ENV === "production") throw new Error("seed-dev is for development databases only");

interface TopCandidate {
	question: string;
	intent: KeywordIntent | null;
	template: KeywordTemplate | null;
	score: number;
	aiGap: number;
	components: ScoreBreakdown["components"];
	competitorCited: boolean;
	siteHasPage: boolean;
	results: string[];
	note: string | null;
	sources: string[];
}

// --- parse the output file
const home = (f: string) => f.replace(/^~/, process.env.HOME ?? "~");
const text = readFileSync(home(values.file), "utf8");
const summaryEnd = text.indexOf("\n}\n") + 2;
const summary = JSON.parse(text.slice(0, summaryEnd)) as { costUsd: number; tokens: { in: number; out: number }; webSearches: number; seconds: number; output: unknown };
const arrayStart = text.indexOf("[", summaryEnd);
const arrayEnd = text.indexOf("\n]\n", arrayStart) + 2;
const top = JSON.parse(text.slice(arrayStart, arrayEnd)) as TopCandidate[];
const remaining = text
	.slice(arrayEnd)
	.split("\n")
	.map((l) => /^\s*(0\.\d+|1(?:\.0+)?)\s{2,}(.+?)\s*$/.exec(l))
	.filter((m): m is RegExpExecArray => m !== null)
	.map((m) => ({ score: Number(m[1]), question: m[2]! }));

const SOURCE_KINDS = new Set(["paa", "reddit", "forum", "competitor", "search", "other"]);

function breakdown(c: TopCandidate, ownDomain: string): ScoreBreakdown {
	const results = c.results.map((r) => {
		const domain = r.split(" ")[0]!;
		return { url: `https://${domain}/`, domain, strongAnswer: r.includes("[strong]"), competitor: r.includes("[competitor]"), own: domain === ownDomain };
	});
	const sourceDomains = [...new Set(c.sources.map((s) => hostOf(s.slice(s.indexOf(":") + 1).trim())))];
	return {
		formula: FORMULA_VERSION,
		rank: c.score,
		aiGap: c.aiGap,
		components: c.components,
		weights: { ...AI_GAP_WEIGHTS, ...Object.fromEntries(Object.entries(RANK_WEIGHTS).map(([k, v]) => [`rank.${k}`, v])), "rank.competitorBoost": COMPETITOR_BOOST },
		inputs: { results, competitorCited: c.competitorCited, siteHasPage: c.siteHasPage, siteHasPageBecause: [], sourceDomains },
		note: c.note,
	};
}

function hostOf(url: string) {
	try {
		return new URL(url).hostname.replace(/^www\./, "");
	} catch {
		return url;
	}
}

// --- write
const pool = createPool(process.env.DATABASE_URL, 2);
const db = createDatabase(pool);
try {
	let site = await db.sites.findBySlug(values.site);
	if (!site && values.create) site = await db.sites.create({ slug: values.site, profile: SiteProfileSchema.parse(bemeProfile()) });
	if (!site) throw new Error(`no site with slug ${values.site}; create it through the API first, or pass --create`);
	const scope = db.forSite(site.id);
	const now = Date.now();
	const at = (hoursAgo: number) => new Date(now - hoursAgo * 3600_000);

	async function seedRun(job: string, key: string, hoursAgo: number, minutes: number, result: { status: "succeeded" | "failed" | "refused"; output?: unknown; error?: string; errorCode?: string }, usage?: { in: number; out: number; web: number; usd: number }) {
		const { run, created } = await scope.runs.insertOrGet({ job, idempotencyKey: key, trigger: "schedule", input: {}, createdAt: at(hoursAgo) });
		if (!created) return run;
		await scope.runs.claim(run.id, at(hoursAgo), at(hoursAgo + 1));
		if (usage) await scope.runs.addUsage(run.id, { inputTokens: usage.in, outputTokens: usage.out, cacheReadTokens: 0, cacheWriteTokens: 0, webSearches: usage.web, costMicros: usage.usd * 1_000_000 });
		return scope.runs.finish(run.id, { ...result, finishedAt: at(hoursAgo - minutes / 60) });
	}

	await seedRun("crawl", "seed-crawl-1", 76, 3, { status: "succeeded", output: {} });
	const research = await seedRun(
		"research",
		"seed-research-1",
		50,
		summary.seconds / 60,
		{ status: "succeeded", output: summary.output },
		{ in: summary.tokens.in, out: summary.tokens.out, web: summary.webSearches, usd: summary.costUsd },
	);
	await seedRun("write", "seed-write-1", 5, 2, {
		status: "failed",
		error: 'model output for agent "writer" failed schema validation after one retry',
		errorCode: "ModelOutputInvalidError",
	});

	const inserted = await scope.keywords.insertBatch(
		top.map((c) => ({
			question: c.question,
			intent: c.intent,
			template: c.template,
			aiGap: c.aiGap,
			score: c.score,
			scoreBreakdown: breakdown(c, site.profile.domain),
			sources: c.sources.map((s) => {
				const i = s.indexOf(":");
				const kind = s.slice(0, i).trim();
				return { url: s.slice(i + 1).trim(), title: null, kind: (SOURCE_KINDS.has(kind) ? kind : "other") as "other" };
			}),
			runId: research.id,
		})),
	);

	let added = 0;
	for (const r of remaining) {
		try {
			const k = await scope.keywords.create({ question: r.question });
			// The repository has no setter for a research score; this dev-only update stays site-scoped.
			await pool.query("update keywords set score = $1, run_id = $2 where site_id = $3 and id = $4", [r.score, research.id, site.id, k.id]);
			added++;
		} catch {
			// already seeded
		}
	}

	// A realistic week: a few decided already, the rest waiting for review.
	const all = await scope.keywords.list({ status: "new", limit: 200 });
	const byQ = (q: string) => all.find((k) => k.question === q);
	const decide = [
		["How do I set up auto DM on Instagram?", "approve"],
		["What is the best Instagram DM automation tool for creators?", "approve"],
		["Can creators automatically send DMs after comments?", "approve"],
		["What's the difference between comment-to-DM and keyword automation?", "approve"],
		["Is an AI agent just a smarter chatbot?", "reject"],
		["Do I need 10,000 followers to set up automated DMs?", "reject"],
		["What software do creator teams use alongside Telegram payments?", "reject"],
	] as const;
	for (const [q, action] of decide) {
		const k = byQ(q);
		if (!k) continue;
		if (action === "approve") await scope.keywords.approve(k.id, at(30));
		else await scope.keywords.reject(k.id, at(30));
	}

	const knowledge = values["brand-pack"] ? await seedKnowledge(scope, JSON.parse(readFileSync(home(values["brand-pack"]), "utf8")), at, seedRun) : null;
	const posts = values.posts ? await seedPosts(scope, site, values.posts.split(",").map((f) => JSON.parse(readFileSync(home(f), "utf8"))), at, seedRun) : null;
	// Repositories stamp rows with the current time; spread them over the last days like a real week (dev-only, still site-scoped).
	if (posts) {
		await pool.query(
			`update posts p set created_at = now() - make_interval(hours => (8 + o.n * 7)::int), updated_at = coalesce(p.published_at, now() - make_interval(hours => (2 + o.n * 5)::int))
			 from (select id, row_number() over (order by created_at) as n from posts where site_id = $1) o where p.id = o.id and p.site_id = $1`,
			[site.id],
		);
	}

	const counts = await scope.keywords.counts();
	console.log(JSON.stringify({ site: site.slug, insertedTop: inserted.length, insertedRemaining: added, counts, knowledge, posts }));
} finally {
	await pool.end();
}
