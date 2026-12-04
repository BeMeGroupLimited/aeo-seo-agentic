/**
 * Live content-quality evaluation: real Claude, BeMe's demo profile, an
 * in-memory store, a throwaway database on the test Postgres (18110). Not part
 * of the test suite; costs money. The spend cap is the site's monthly budget,
 * enforced by the model router before every call.
 *
 *   QUALITY_INPUT=~/dev/tmp/content-quality/input.json   { facts: [{text, sourceRef}], keywords: [{question, template, intent}] }
 *   QUALITY_OUT=~/dev/tmp/content-quality                 drafts and report.json go here
 *   QUALITY_STEP=write | research                         research runs once on the same site afterwards
 *   QUALITY_CAP_USD=4                                     cap for what this database records (lower it by spend from earlier runs)
 *   QUALITY_RESEARCH_USD=1.35                             research allowance (it stores nothing if stopped midway)
 *   ANTHROPIC_API_KEY=… EMBEDDINGS_CACHE_DIR=… node apps/engine/test/live/content-quality-live.ts
 *
 * The facts file stays outside the repository (it is the client's knowledge).
 */
import { SiteProfileSchema, type Keyword } from "@aeo/contracts";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import pg from "pg";
import { bemeProfile } from "../../../../infra/mvp/scripts/mvp.ts";
import { listKeywords } from "../../src/approval/index.ts";
import { latestChecks } from "../../src/checks/index.ts";
import { systemClock } from "../../src/clock.ts";
import { runMigrations } from "../../src/db/migrate.ts";
import { createPool } from "../../src/db/pool.ts";
import { createDatabase } from "../../src/db/scoped.ts";
import { createEngine } from "../../src/engine.ts";
import { createInlineQueue } from "../../src/jobs/queue.ts";
import { createAnthropicPort } from "../../src/model/anthropic.ts";
import { DEFAULT_MODEL } from "../../src/model/router.ts";
import { moduleJobs } from "../../src/modules.ts";
import { createEnvelope, generateMasterKey, parseKeyring } from "../../src/secrets/envelope.ts";
import { createMemoryStore } from "../../src/stores/memory.ts";

if (!process.env.ANTHROPIC_API_KEY) throw new Error("ANTHROPIC_API_KEY is not set");
const ADMIN = process.env.QUALITY_PG_ADMIN ?? "postgres://postgres:test@127.0.0.1:18110/postgres";
const DB = "aeo_test_quality_live";
const OUT = process.env.QUALITY_OUT ?? path.join(process.env.HOME!, "dev/tmp/content-quality");
const INPUT = JSON.parse(readFileSync(process.env.QUALITY_INPUT ?? path.join(OUT, "input.json"), "utf8")) as {
	facts: { text: string; sourceRef: string }[];
	keywords: { question: string; template: Keyword["template"]; intent: Keyword["intent"] }[];
};
const STEP = process.env.QUALITY_STEP ?? "write";
const CAP = Number(process.env.QUALITY_CAP_USD ?? "4");
mkdirSync(OUT, { recursive: true });

const url = new URL(ADMIN);
url.pathname = `/${DB}`;
if (STEP === "write") {
	const admin = new pg.Client({ connectionString: ADMIN });
	await admin.connect();
	await admin.query(`drop database if exists ${DB} with (force)`);
	await admin.query(`create database ${DB}`);
	await admin.end();
}
const pool = createPool(url.toString(), 4);
if (STEP === "write") await runMigrations(pool);
const db = createDatabase(pool);
const store = createMemoryStore({ clock: systemClock });
const engine = createEngine({
	db,
	clock: systemClock,
	envelope: createEnvelope(parseKeyring(JSON.stringify({ 1: generateMasterKey() }))),
	modelPort: createAnthropicPort(),
	modelConfig: { defaultModel: DEFAULT_MODEL, agents: {} },
	storeResolver: () => store,
	jobs: moduleJobs,
	createQueue: ({ run }) => createInlineQueue(run),
	log: (m, d) => console.error("[engine]", m, JSON.stringify(d ?? {}).slice(0, 300)),
});

const round = (n: number) => Math.round(n * 10000) / 10000;

async function spent(siteId: string): Promise<number> {
	return (await db.forSite(siteId).runs.list({ limit: 500 })).reduce((s, r) => s + r.costUsd, 0);
}

if (STEP === "write") {
	const site = await engine.sites.create(
		{ slug: "beme-quality", profile: SiteProfileSchema.parse({ ...bemeProfile(), paused: false, dailyCap: 20, monthlyBudgetUsd: Math.min(2.6, CAP) }) },
		"system",
	);
	const scope = db.forSite(site.id);
	for (const f of INPUT.facts) await scope.kbChunks.create({ source: "human", text: f.text, sourceRef: f.sourceRef });
	const report: Record<string, unknown>[] = [];
	for (const [i, k] of INPUT.keywords.entries()) {
		const kw = await scope.keywords.create({ question: k.question, template: k.template, intent: k.intent });
		await scope.keywords.approve(kw.id, new Date());
		const { run } = await engine.runJob({ name: "write", siteId: site.id, input: { keywordId: kw.id }, idempotencyKey: `quality-${i}`, trigger: "operator" });
		const post = await scope.posts.findByKeyword(kw.id);
		const runs = await scope.runs.list({ limit: 200 });
		const cap = runs.find((r) => r.job === "check-and-publish" && (r.output as { postId?: string } | null)?.postId === post?.id);
		const checks = post ? await scope.checks.listForPost(post.id) : [];
		const out = (cap?.output ?? {}) as { attempts?: unknown; revision?: unknown; gates?: { gate: string; pass: boolean; info?: { score?: number } }[] };
		const final = post ? await latestChecks(scope, post.id) : [];
		const content = post ? (await scope.posts.get(post.id)).content : {};
		const entry = {
			question: k.question,
			template: k.template,
			writeRun: { status: run.status, error: run.error, costUsd: round(run.costUsd) },
			checkRun: cap && { status: cap.status, error: cap.error, costUsd: round(cap.costUsd) },
			costUsd: round(run.costUsd + (cap?.costUsd ?? 0)),
			state: post?.state,
			writerFix: (content as { writerFix?: unknown }).writerFix ?? null,
			attempts: out.attempts,
			revision: out.revision,
			finalGates: final.map((c) => ({
				gate: c.gate,
				pass: c.pass,
				score: c.gate === "review" ? ((c.reasons[0]?.detail as { score?: number } | undefined)?.score ?? (out.gates?.find((g) => g.gate === "review")?.info?.score ?? null)) : null,
				reasons: c.reasons.map((r) => ({ code: r.code, message: r.message })),
			})),
			checksRecorded: checks.length,
		};
		report.push(entry);
		writeFileSync(path.join(OUT, `draft-${i + 1}-${k.template}.json`), JSON.stringify({ ...entry, brief: content.brief, draft: content.draft, previousDraft: (content.revision as { previousDraft?: unknown } | undefined)?.previousDraft ?? null }, null, 2));
		console.error(`[quality] ${i + 1}/${INPUT.keywords.length} ${k.template} → ${post?.state} ($${entry.costUsd}); total $${round(await spent(site.id))}`);
	}
	const total = round(await spent(site.id));
	writeFileSync(path.join(OUT, "report-write.json"), JSON.stringify({ siteId: site.id, totalCostUsd: total, posts: report }, null, 2));
	console.log(JSON.stringify({ totalCostUsd: total, posts: report.map((p) => ({ q: p.question, state: p.state, cost: p.costUsd, attempts: p.attempts, revision: p.revision })) }, null, 2));
} else {
	const site = (await db.sites.findBySlug("beme-quality"))!;
	const before = await spent(site.id);
	const allowance = Math.min(Number(process.env.QUALITY_RESEARCH_USD ?? "1.35"), CAP - before - 0.05);
	if (allowance <= 0.2) throw new Error(`not enough left under the cap (spent $${before})`);
	await engine.sites.update(site.id, { monthlyBudgetUsd: round(before + allowance) }, "system");
	const { run } = await engine.runJob({ name: "research", siteId: site.id, input: { discoverCount: 24, maxGapPool: 20, minCandidates: 12 }, idempotencyKey: "quality-research", trigger: "operator" });
	const { keywords } = await listKeywords(db.forSite(site.id), { status: "new", limit: 100 });
	const scores = keywords.map((k) => k.score ?? 0).sort((a, b) => a - b);
	const median = scores.length ? (scores.length % 2 ? scores[(scores.length - 1) / 2]! : (scores[scores.length / 2 - 1]! + scores[scores.length / 2]!) / 2) : null;
	const summary = {
		run: { status: run.status, error: run.error, costUsd: round(run.costUsd), webSearches: run.webSearches, output: run.output },
		candidates: keywords.length,
		spread: { min: scores[0] ?? null, median, max: scores.at(-1) ?? null },
		top5: keywords.slice(0, 5).map((k) => ({ score: k.score, question: k.question, template: k.template, intent: k.intent, components: k.scoreBreakdown?.components, askers: k.scoreBreakdown?.inputs.askers, strongExact: k.scoreBreakdown?.inputs.strongExactAnswers })),
		all: keywords.map((k) => ({ score: k.score, aiGap: k.aiGap, question: k.question, template: k.template, intent: k.intent, components: k.scoreBreakdown?.components })),
		totalCostUsd: round(await spent(site.id)),
	};
	writeFileSync(path.join(OUT, "report-research.json"), JSON.stringify(summary, null, 2));
	console.log(JSON.stringify({ ...summary, all: undefined }, null, 2));
}
await engine.close();
