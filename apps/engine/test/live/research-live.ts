/**
 * Live smoke for the research job: real Claude with the server-side web search
 * tool, in a throwaway database, capped at US$2 (the site's monthly budget).
 *
 *   createdb: this script creates database `aeo_live_research` on the test Postgres (18110) and migrates it.
 *   run:      node --env-file=<file with ANTHROPIC_API_KEY> test/live/research-live.ts
 *
 * Never prints the key. Output: the top candidates with score breakdowns and sources, the run's cost and tokens.
 */
import { SiteProfileSchema, type Keyword } from "@aeo/contracts";
import pg from "pg";
import { createManualClock } from "../../src/clock.ts";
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
import { listKeywords } from "../../src/approval/index.ts";

if (!process.env.ANTHROPIC_API_KEY) throw new Error("ANTHROPIC_API_KEY is not set (pass --env-file)");
const ADMIN = "postgres://postgres:test@127.0.0.1:18110/postgres";
const DB = "aeo_live_research";

const admin = new pg.Client({ connectionString: ADMIN });
await admin.connect();
await admin.query(`drop database if exists ${DB} with (force)`);
await admin.query(`create database ${DB}`);
await admin.end();
const url = new URL(ADMIN);
url.pathname = `/${DB}`;
const pool = createPool(url.toString(), 4);
await runMigrations(pool);
const db = createDatabase(pool);

const clock = createManualClock();
const engine = createEngine({
	db,
	clock,
	envelope: createEnvelope(parseKeyring(JSON.stringify({ 1: generateMasterKey() }))),
	modelPort: createAnthropicPort(),
	modelConfig: { defaultModel: DEFAULT_MODEL, agents: {} },
	storeResolver: () => createMemoryStore({ clock }),
	jobs: moduleJobs,
	createQueue: ({ run }) => createInlineQueue(run),
	log: (m, d) => console.error("[log]", m, JSON.stringify(d ?? {})),
});

const site = await engine.sites.create(
	{
		profile: SiteProfileSchema.parse({
			name: "BeMe",
			domain: "bemeapp.ai",
			forbiddenTopics: ["adult content", "medical advice"],
			monthlyBudgetUsd: 2, // the live-smoke spend cap: the router refuses a call once month-to-date reaches it
		}),
	},
	"system",
);
const scope = db.forSite(site.id);
const facts = [
	"BeMe is a digital twin for content creators: an AI agent that replies to fans in the creator's own voice and tone, around the clock, in every language.",
	"BeMe Agent handles the full fan journey from first message to closed sale, so creators can focus on creating.",
	"Creators connect Telegram, Instagram DMs, WhatsApp and more in minutes, then train the agent with their tone, personality, offers and boundaries.",
	"BeMe follows up with fans so no opportunity slips away and sells the creator's content 24/7.",
	"Pricing, agencies and platforms pages exist; the site targets creators and creator agencies who monetise through fan conversations.",
];
for (const text of facts) await scope.kbChunks.create({ source: "human", text, sourceRef: "bemeapp.ai home page" });

const started = Date.now();
const { run } = await engine.runJob({ name: "research", siteId: site.id, input: {}, idempotencyKey: "live-1", trigger: "test" });
console.log(JSON.stringify({ status: run.status, error: run.error, errorCode: run.errorCode, seconds: Math.round((Date.now() - started) / 1000), costUsd: run.costUsd, tokens: { in: run.inputTokens, out: run.outputTokens, cacheRead: run.cacheReadTokens, cacheWrite: run.cacheWriteTokens }, webSearches: run.webSearches, output: run.output }, null, 2));

if (run.status === "succeeded") {
	const { keywords } = await listKeywords(scope, { status: "new", limit: 100 });
	const show = (k: Keyword) => ({
		question: k.question,
		intent: k.intent,
		template: k.template,
		volume: k.volume,
		difficulty: k.difficulty,
		score: k.score,
		aiGap: k.aiGap,
		components: k.scoreBreakdown?.components,
		competitorCited: k.scoreBreakdown?.inputs.competitorCited,
		siteHasPage: k.scoreBreakdown?.inputs.siteHasPage,
		results: k.scoreBreakdown?.inputs.results.map((r) => `${r.domain}${r.strongAnswer ? " [strong]" : ""}${r.competitor ? " [competitor]" : ""}${r.own ? " [own]" : ""}`),
		note: k.scoreBreakdown?.note,
		sources: k.sources.map((s) => `${s.kind}: ${s.url}`),
	});
	console.log(`\n${keywords.length} candidates stored; top 10:`);
	console.log(JSON.stringify(keywords.slice(0, 10).map(show), null, 2));
	console.log("\nremaining candidates:");
	for (const k of keywords.slice(10)) console.log(`${k.score?.toFixed(3)}  ${k.question}`);
}
await engine.close();
