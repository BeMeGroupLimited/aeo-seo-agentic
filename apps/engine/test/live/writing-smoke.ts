/**
 * Live smoke for write → check-and-publish with real Claude and a real
 * EmDash (the M0 spike stack, site A). Not part of the test suite; costs
 * money. The site's monthly budget is the spend cap (default US$4), enforced
 * by the model router.
 *
 *   ANTHROPIC_API_KEY=… SMOKE_PG_ADMIN=postgres://postgres:…@127.0.0.1:18110/postgres \
 *   SMOKE_SPIKE_ENV=infra/spike/.env SMOKE_SPIKE_PG_PORT=15432 \
 *   SMOKE_EMDASH_API=http://127.0.0.1:18088 SMOKE_CLIENT_A=http://127.0.0.1:18081 \
 *   node apps/engine/test/live/writing-smoke.ts
 *
 * SMOKE_STEP=release (same env) then plays the operator on a held post: an
 * edit through PUT /posts/:id/draft that addresses the review notes, then
 * POST /posts/:id/release, over the HTTP API with a dev login.
 *
 * The knowledge chunks are facts stated on bemeapp.ai's public home page
 * (fetched 2026-12-04). The site is client-a.example, the spike's stand-in
 * client domain, so canonical URLs match what site A's EmDash renders.
 */
import { SiteProfileSchema } from "@aeo/contracts";
import { createHash, randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import pg from "pg";
import { latestChecks } from "../../src/checks/index.ts";
import { systemClock } from "../../src/clock.ts";
import { runMigrations } from "../../src/db/migrate.ts";
import { createPool } from "../../src/db/pool.ts";
import { createDatabase } from "../../src/db/scoped.ts";
import { createEngine } from "../../src/engine.ts";
import { createAnthropicPort } from "../../src/model/anthropic.ts";
import { DEFAULT_MODEL } from "../../src/model/router.ts";
import { createEnvelope, generateMasterKey, parseKeyring } from "../../src/secrets/envelope.ts";
import { defaultStoreResolver, EMDASH_TOKEN_SECRET } from "../../src/stores/index.ts";
import { moduleJobs } from "../../src/modules.ts";

const env = (k: string, d?: string) => {
	const v = process.env[k] ?? d;
	if (v === undefined) throw new Error(`set ${k}`);
	return v;
};
const PG_ADMIN = env("SMOKE_PG_ADMIN");
const DB = env("SMOKE_DB", "aeo_smoke_writing");
const API = env("SMOKE_EMDASH_API", "http://127.0.0.1:18088");
const CLIENT_A = env("SMOKE_CLIENT_A", "http://127.0.0.1:18081");
const BUDGET = Number(env("SMOKE_BUDGET_USD", "4"));
const QUERY = env("SMOKE_QUERY", "What is an AI digital twin for creators?");

const FACTS = [
	"BeMe Agent handles a creator's fan conversations and sells their content around the clock, so the creator can focus on creating.",
	"BeMe describes itself as the creator's digital twin: trained in the creator's voice, it engages their audience and closes sales 24/7.",
	"Getting started with BeMe takes 3 steps: connect your channels, train it in your voice, and earn while you create.",
	"Creators set their BeMe's tone, personality, offers and boundaries. Options include energy (calm, balanced or high-impact), personality (friendly, bold, playful or professional) and a casual or polished language style, with a live preview.",
	"Creators can block topics their BeMe should never discuss and choose how it responds when a conversation goes off-track. BeMe never makes promises the creator hasn't approved, and the settings stay private.",
	"BeMe recommends and sells a creator's offers at the right moment and handles FAQs, objections and follow-ups automatically. It has a real-time revenue and conversion dashboard.",
	"Telegram is live (in beta) with auto-replies to every DM, content delivery, payment handling and custom fan menus. Instagram DM and WhatsApp are listed as coming soon.",
	"BeMe pricing: a 5% commission on every paid plan and 10% on the Free plan. 1 credit equals 1 reply BeMe sends to a fan, not $1. There is no charge to start and creators can cancel anytime.",
	"BeMe says a creator can get their BeMe live in under 10 minutes.",
	"BeMe is a product of BeMe Group Limited.",
];

function ulid(): string {
	const A = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
	let time = Date.now();
	let head = "";
	for (let i = 0; i < 10; i++) {
		head = A[time % 32] + head;
		time = Math.floor(time / 32);
	}
	return head + [...randomBytes(16)].map((b) => A[b % 32]).join("");
}

/** Mint site A's Author token by SQL, as tests/e2e/bootstrap.ts does (EmDash cannot mint one for a non-Admin over its API). */
async function mintAuthorToken(): Promise<string> {
	const spikeEnv = Object.fromEntries(
		readFileSync(env("SMOKE_SPIKE_ENV"), "utf8")
			.split("\n")
			.flatMap((l) => {
				const m = /^\s*([A-Z0-9_]+)=(.*)$/.exec(l);
				return m ? [[m[1]!, m[2]!.trim()]] : [];
			}),
	);
	const c = new pg.Client({ host: "127.0.0.1", port: Number(env("SMOKE_SPIKE_PG_PORT", "15432")), user: "site_a", database: "site_a", password: spikeEnv.SITE_A_DB_PASSWORD });
	await c.connect();
	try {
		const { rows } = await c.query<{ id: string }>(
			`INSERT INTO users (id, email, name, role, email_verified) VALUES ($1, 'engine-author@example.test', 'Engine Author', 30, 1)
			 ON CONFLICT (email) DO UPDATE SET role = 30 RETURNING id`,
			[ulid()],
		);
		const raw = `ec_pat_${randomBytes(32).toString("base64url")}`;
		await c.query("DELETE FROM _emdash_api_tokens WHERE name = 'engine-smoke-author'");
		await c.query(`INSERT INTO _emdash_api_tokens (id, name, token_hash, prefix, user_id, scopes) VALUES ($1, 'engine-smoke-author', $2, $3, $4, $5)`, [
			ulid(),
			createHash("sha256").update(raw, "utf8").digest("base64url"),
			raw.slice(0, 11),
			rows[0]!.id,
			JSON.stringify(["content:read", "content:write", "media:read", "media:write"]),
		]);
		await c.query(`INSERT INTO options (name, value) VALUES ('emdash:setup_complete', 'true') ON CONFLICT (name) DO UPDATE SET value = EXCLUDED.value`);
		await c.query(`INSERT INTO options (name, value) VALUES ('site:url', $1) ON CONFLICT (name) DO UPDATE SET value = EXCLUDED.value`, [JSON.stringify("https://client-a.example")]);
		await c.query(`INSERT INTO options (name, value) VALUES ('site:title', $1) ON CONFLICT (name) DO UPDATE SET value = EXCLUDED.value`, [JSON.stringify("BeMe")]);
		return raw;
	} finally {
		await c.end();
	}
}

async function freshDatabase(): Promise<string> {
	const admin = new pg.Client({ connectionString: PG_ADMIN });
	await admin.connect();
	await admin.query(`drop database if exists ${DB} with (force)`);
	await admin.query(`create database ${DB}`);
	await admin.end();
	const url = new URL(PG_ADMIN);
	url.pathname = `/${DB}`;
	const pool = new pg.Pool({ connectionString: url.toString(), max: 1 });
	await runMigrations(pool);
	await pool.end();
	return url.toString();
}

async function main() {
	const release = process.env.SMOKE_STEP === "release";
	const dbUrl = release ? Object.assign(new URL(PG_ADMIN), { pathname: `/${DB}` }).toString() : await freshDatabase();
	const db = createDatabase(createPool(dbUrl, 4));
	const engine = createEngine({
		db,
		clock: systemClock,
		envelope: createEnvelope(parseKeyring(JSON.stringify({ 1: generateMasterKey() }))),
		modelPort: createAnthropicPort(),
		modelConfig: { defaultModel: DEFAULT_MODEL, agents: {} },
		storeResolver: defaultStoreResolver,
		jobs: moduleJobs,
		devLogin: true,
		log: (m, d) => console.error(`[engine] ${m}`, d?.error ?? ""),
	});

	if (release) return releaseStep(engine, db);

	const site = await engine.sites.create(
		{
			slug: "beme-demo",
			profile: SiteProfileSchema.parse({
				name: "BeMe",
				domain: "client-a.example",
				path: "/blog",
				framework: "vite",
				paused: false,
				dailyCap: 1,
				monthlyBudgetUsd: BUDGET,
				timeZone: "Asia/Singapore",
				allowedOutboundDomains: ["telegram.org"],
				forbiddenClaims: ["guaranteed income", "get rich quick"],
				forbiddenTopics: ["adult content"],
				callsToAction: [
					{ label: "Get started free", url: "https://client-a.example/signup", placement: "end" },
					{ label: "Book a demo", url: "https://client-a.example/demo", placement: "inline" },
				],
				theme: {
					headerLinks: [
						{ label: "How it works", url: "https://client-a.example/#how-it-works" },
						{ label: "Pricing", url: "https://client-a.example/#pricing" },
						{ label: "Platforms", url: "https://client-a.example/#platforms" },
					],
				},
				store: { kind: "emdash", baseUrl: `${API}/s/a` },
			}),
		},
		"system",
	);
	await engine.secrets.forSite(site.id).put(EMDASH_TOKEN_SECRET, await mintAuthorToken());
	const scope = db.forSite(site.id);
	for (const text of FACTS) await scope.kbChunks.create({ source: "human", text, sourceRef: "https://bemeapp.ai/ (home page, 2026-12-04)" });
	const kw = await scope.keywords.create({ question: QUERY, template: "answer", intent: "informational" });
	await scope.keywords.approve(kw.id, new Date());

	const { run } = await engine.runJob({ name: "write", siteId: site.id, input: {}, idempotencyKey: "smoke-1", trigger: "operator" });
	const runs = await scope.runs.list({ limit: 20 });
	const [post] = await scope.posts.list();
	const report: Record<string, unknown> = {
		write: { status: run.status, error: run.error, output: run.output },
		runs: runs.map((r) => ({ job: r.job, status: r.status, error: r.error, inTokens: r.inputTokens, outTokens: r.outputTokens, costUsd: r.costUsd })),
		post: post && { id: post.id, state: post.state, slug: post.slug, title: post.title, url: post.url, storeId: post.storeId },
		gates: post && (await latestChecks(scope, post.id)).map((c) => ({ gate: c.gate, pass: c.pass, reasons: c.reasons })),
		review: runs.find((r) => r.job === "check-and-publish")?.output,
		totalCostUsd: runs.reduce((s, r) => s + r.costUsd, 0),
		clientUrl: post?.slug ? `${CLIENT_A}/blog/${post.slug}` : null,
		draft: post?.content.draft,
		stripped: post?.content.stripped,
	};
	console.log(JSON.stringify(report, null, 2));
	await engine.close();
}

/** The operator's held-queue flow: read the held post, edit it, release it. */
async function releaseStep(engine: ReturnType<typeof createEngine>, db: ReturnType<typeof createDatabase>) {
	const site = (await db.sites.findBySlug("beme-demo"))!;
	// This process has a new master key, so store the (re-minted) Author token again.
	await engine.secrets.forSite(site.id).put(EMDASH_TOKEN_SECRET, await mintAuthorToken());
	const call = async (path: string, method = "GET", body?: unknown, cookie?: string) => {
		const res = await engine.app.request(`http://engine.local${path}`, {
			method,
			headers: { ...(body !== undefined ? { "content-type": "application/json" } : {}), ...(cookie ? { cookie } : {}) },
			body: body === undefined ? undefined : JSON.stringify(body),
		});
		return { status: res.status, json: (await res.json()) as any, setCookie: res.headers.get("set-cookie") };
	};
	const login = await call("/api/auth/dev-login", "POST", {});
	const cookie = login.setCookie!.split(";")[0]!;
	const held = await call(`/api/sites/${site.id}/posts?state=held`, "GET", undefined, cookie);
	const postId = held.json.posts[0].id as string;
	const detail = await call(`/api/sites/${site.id}/posts/${postId}`, "GET", undefined, cookie);
	const d = detail.json.draft;
	// The operator's fixes, from the reviewer's notes: drop the section that repeats the answer,
	// replace the weak "Who makes BeMe?" FAQ with real questions, and keep only stated facts.
	const edited = {
		...d,
		title: "What Is an AI Digital Twin for Creators?",
		sections: d.sections.filter((s: { heading: string }) => !s.heading.toLowerCase().startsWith("the short answer")),
		faq: [
			...d.faq.filter((f: { question: string }) => f.question !== "Who makes BeMe?"),
			{ question: "Which platforms does it work on?", answer: "Telegram is live in beta, with auto-replies, content delivery, payment handling and custom fan menus. Instagram DM and WhatsApp are listed as coming soon." },
			{ question: "Can it make promises on my behalf?", answer: "No. BeMe never makes promises the creator hasn't approved, and creators can block topics it should never discuss." },
		],
	};
	const edit = await call(`/api/sites/${site.id}/posts/${postId}/draft`, "PUT", { draft: edited }, cookie);
	const rel = await call(`/api/sites/${site.id}/posts/${postId}/release`, "POST", {}, cookie);
	const after = await call(`/api/sites/${site.id}/posts/${postId}`, "GET", undefined, cookie);
	const audit = await call(`/api/sites/${site.id}/audit?limit=20`, "GET", undefined, cookie);
	const digest = await call(`/api/sites/${site.id}/digest`, "GET", undefined, cookie);
	console.log(
		JSON.stringify(
			{
				heldList: held.json.posts.map((p: any) => ({ id: p.id, title: p.title, failingGates: p.failingGates })),
				heldFailing: detail.json.failing,
				edit: { status: edit.status, state: edit.json.post?.state },
				release: { status: rel.status, run: rel.json.run && { id: rel.json.run.id, job: rel.json.run.job, status: rel.json.run.status, output: rel.json.run.output } },
				post: after.json.post,
				checksAfterRelease: after.json.checks.map((c: any) => ({ gate: c.gate, pass: c.pass, runId: c.runId })),
				audit: audit.json.entries.map((e: any) => ({ action: e.action, actor: e.actor, runId: e.runId })),
				digest: digest.json.digest,
			},
			null,
			2,
		),
	);
	await engine.close();
}

main().catch((e) => {
	console.error(e);
	process.exit(1);
});
