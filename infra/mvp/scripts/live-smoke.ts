// Live smoke on the MVP stack with real Claude (cost-capped). Run after
// `ANTHROPIC_API_KEY=… pnpm mvp:up` and `ANTHROPIC_API_KEY=… pnpm mvp:seed-beme`:
//
//   pnpm exec node infra/mvp/scripts/live-smoke.ts [--out DIR] [--cap 3]
//
// Everything goes through the admin API as an operator would: wait for BeMe's
// onboarding (crawl → code-read → brand-pack), add operator facts from
// bemeapp.ai's public pages, run a small research pass, approve one keyword,
// resume BeMe, run `write`, then report each gate, the URL, the canonical and
// JSON-LD, the spend, and a 1440-wide screenshot of the post (host Chrome).
// BeMe is paused again at the end. Stops as soon as spend passes the cap.
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

import { operatorSession, PORTS } from "./mvp.ts";

const args = process.argv.slice(2);
const opt = (name: string, dflt: string) => {
	const i = args.indexOf(name);
	return i >= 0 && args[i + 1] ? args[i + 1]! : dflt;
};
const OUT = path.resolve(opt("--out", path.join(process.env.HOME ?? ".", "dev/tmp/mvp-integration")));
const CAP = Number(opt("--cap", "3"));
const BLOG = `http://127.0.0.1:${PORTS.clientFirst}/blog`;
mkdirSync(OUT, { recursive: true });

// Read from bemeapp.ai's home, pricing, FAQ and help pages on 4 December 2026
// (the same source as infra/demo/scripts/sample-posts.ts).
const FACTS = [
	"One BeMe credit pays for one reply your BeMe sends to a fan; a credit is not one dollar.",
	"When the credit balance reaches zero, your BeMe pauses replies. Fan messages still arrive; they get a reply once you have credits again, after your subscription renews or you upgrade.",
	"Each paid BeMe plan includes a monthly credit allowance, and you can top up credits anytime.",
	"BeMe's Free plan costs $0 a month, includes 600 credits when you join and takes 10% commission on sales. The paid plans take 5% commission.",
	"To connect Telegram, open Settings in the BeMe dashboard, go to Profile and scroll to Telegram, pick your country code, enter the phone number your fans message, tap Send code, then enter the code Telegram sends inside the Telegram app.",
	"Connecting Telegram is required to go live. Your BeMe replies to fans through your own Telegram account, only in chats your account already has, and never messages people first.",
	"My BeMe is a private sandbox chat in the dashboard that uses your live settings, so you can check the tone and that your boundaries hold before going live.",
	"In boundaries you block topics your BeMe should never discuss and choose how it responds when a conversation goes off-track. It never makes promises you have not approved.",
	"Identity verification is only needed before your first payout. BeMe uses Sumsub: you upload a government ID and take a selfie, and the final review usually takes 1 to 2 business days.",
	"Once approved, payouts by bank transfer usually arrive within 3 to 5 business days, depending on your country and bank. There is no charge to start and you can cancel anytime.",
];

const api = await operatorSession();
const log = (msg: string) => console.log(`[live] ${msg}`);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const sites = (await api("/api/sites")).body.sites as { id: string; profile: { domain: string; paused: boolean } }[];
const beme = sites.find((s) => s.profile.domain === "bemeapp.ai");
if (!beme) throw new Error("run pnpm mvp:seed-beme first");
const S = `/api/sites/${beme.id}`;

async function spend(): Promise<number> {
	return (await api(`${S}/spend`)).body.monthToDateUsd as number;
}
async function guard(step: string) {
	const usd = await spend();
	log(`spend so far $${usd.toFixed(4)} (before ${step})`);
	if (usd >= CAP) throw new Error(`spend $${usd.toFixed(4)} reached the $${CAP} cap; stopping before ${step}`);
}
async function waitRun(runId: string, timeoutMs = 20 * 60_000) {
	const deadline = Date.now() + timeoutMs;
	for (;;) {
		const run = (await api(`${S}/runs/${runId}`)).body.run;
		if (["succeeded", "failed", "refused"].includes(run.status)) return run;
		if (Date.now() > deadline) throw new Error(`run ${runId} (${run.job}) still ${run.status}`);
		await sleep(3000);
	}
}
async function latestRun(job: string) {
	return ((await api(`${S}/runs?job=${job}&limit=1`)).body.runs as { id: string; status: string }[])[0];
}

const report: Record<string, unknown> = { startedAt: new Date().toISOString() };

// 1. Onboarding (queued by mvp:seed-beme): wait for each step.
for (const job of ["crawl", "code-read", "brand-pack"]) {
	const deadline = Date.now() + 20 * 60_000;
	let run = await latestRun(job);
	while (!run && Date.now() < deadline) {
		await sleep(3000);
		run = await latestRun(job);
	}
	if (!run) {
		log(`${job}: not run`);
		continue;
	}
	const done = await waitRun(run.id);
	log(`${job}: ${done.status}${done.error ? ` (${done.error})` : ""} cost $${Number(done.costUsd ?? 0).toFixed(4)}`);
	report[job] = { status: done.status, costUsd: done.costUsd, output: done.output, error: done.error ?? null };
}
const chunks = (await api(`${S}/knowledge/chunks?limit=1`)).body;
report.knowledgeBefore = chunks.counts ?? chunks.total ?? null;

// 2. Operator facts.
await guard("facts");
const existing = JSON.stringify((await api(`${S}/knowledge/chunks?source=human&limit=200`)).body);
let added = 0;
for (const text of FACTS) {
	if (existing.includes(text.slice(0, 60))) continue;
	const r = await api(`${S}/knowledge/notes`, { method: "POST", body: { text, title: "From bemeapp.ai (4 Dec 2026)" } });
	if (r.status !== 201) throw new Error(`note failed: ${r.status} ${JSON.stringify(r.body)}`);
	added++;
}
log(`facts: ${added} added (${FACTS.length} total)`);

// 3. A small research pass, then approve the best candidate.
await guard("research");
// A keyword already approved (an earlier run) is written first; otherwise research and approve one.
let keyword = ((await api(`${S}/backlog`)).body.keywords as any[]).find((k) => k.status === "approved");
const fromBacklog = Boolean(keyword);
if (!keyword) keyword = ((await api(`${S}/keywords?status=new&limit=50`)).body.keywords as any[])[0];
if (!keyword) {
	const r = await api(`${S}/jobs/research/run`, { method: "POST", body: { input: { maxCandidates: 6, minCandidates: 3, discoverCount: 10, maxGapPool: 6, gapBatchSize: 3 } } });
	if (r.status !== 202) throw new Error(`research failed to start: ${r.status} ${JSON.stringify(r.body)}`);
	const run = await waitRun(r.body.run.id);
	log(`research: ${run.status}${run.error ? ` (${run.error})` : ""} cost $${Number(run.costUsd ?? 0).toFixed(4)}`);
	report.research = { status: run.status, costUsd: run.costUsd, error: run.error ?? null };
	keyword = ((await api(`${S}/keywords?status=new&limit=50`)).body.keywords as any[])[0];
}
if (!keyword) throw new Error("no keyword candidates");
if (!fromBacklog) {
	const approved = await api(`${S}/keywords/${keyword.id}/approve`, { method: "POST", body: {} });
	if (approved.status !== 200) throw new Error(`approve failed: ${approved.status}`);
}
log(`${fromBacklog ? "from the backlog" : "approved"}: "${keyword.question}" (template ${keyword.template}, score ${keyword.score})`);
report.keyword = { question: keyword.question, template: keyword.template, intent: keyword.intent, score: keyword.score };

// 4. Resume and write.
await guard("write");
const resumed = await api(`${S}/resume`, { method: "POST", body: {} });
if (resumed.status !== 200) throw new Error(`resume failed: ${resumed.status} ${JSON.stringify(resumed.body)}`);
const w = await api(`${S}/jobs/write/run`, { method: "POST", body: { input: { keywordId: keyword.id } } });
const write = await waitRun(w.body.run.id);
log(`write: ${write.status}${write.error ? ` (${write.error})` : ""} cost $${Number(write.costUsd ?? 0).toFixed(4)}`);
const postId = write.output?.postId as string | undefined;
if (!postId) throw new Error(`write produced no post: ${JSON.stringify(write)}`);
let detail: any;
for (let i = 0; i < 200; i++) {
	detail = (await api(`${S}/posts/${postId}`)).body;
	if (["published", "held", "checked"].includes(detail.post.state) && detail.checks.length >= 4) break;
	await sleep(3000);
}
await api(`${S}/pause`, { method: "POST", body: {} });
log(`post ${detail.post.state}: ${detail.post.title} (${detail.draft?.template})`);
for (const c of detail.checks) log(`  gate ${c.gate}: ${c.pass ? "pass" : "FAIL"}${c.reasons.length ? ` ${c.reasons.map((r: any) => `${r.code}: ${r.message}`).join("; ")}` : ""}`);
report.post = { state: detail.post.state, title: detail.post.title, slug: detail.post.slug, url: detail.post.url, template: detail.draft?.template, checks: detail.checks };
report.draft = detail.draft;
const runs = (await api(`${S}/runs?limit=50`)).body.runs as any[];
const review = runs.find((r) => r.job === "check-and-publish");
report.checkAndPublish = review ? { status: review.status, costUsd: review.costUsd, output: review.output } : null;

// 5. The public page, as a crawler sees it.
if (detail.post.state === "published") {
	const res = await fetch(`${BLOG}/${detail.post.slug}`, { headers: { "user-agent": "GPTBot/1.2" } });
	const html = await res.text();
	writeFileSync(path.join(OUT, "post.html"), html);
	const canonical = /<link\b[^>]*rel="canonical"[^>]*href="([^"]+)"/.exec(html)?.[1];
	const ld = [...html.matchAll(/<script\b[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g)].map((m) => JSON.parse(m[1]!));
	const types = ld.flatMap((b) => (Array.isArray(b["@graph"]) ? b["@graph"] : [b])).map((n: any) => n["@type"]);
	log(`GET ${BLOG}/${detail.post.slug} → ${res.status}; canonical ${canonical}; JSON-LD types ${JSON.stringify(types)}`);
	report.page = { status: res.status, canonical, jsonLdTypes: types, jsonLd: ld };
	const sitemap = await (await fetch(`${BLOG}/sitemap-posts.xml`)).text();
	report.inSitemap = sitemap.includes(`https://bemeapp.ai/blog/${detail.post.slug}`);

	// playwright-core is the knowledge module's dependency (the renderer client); host Chrome draws the page.
	const { chromium } = (await import("../../../apps/engine/node_modules/playwright-core/index.mjs" as string)) as typeof import("../../../apps/engine/node_modules/playwright-core/index.d.ts");
	const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH ?? "/usr/bin/google-chrome", headless: true });
	try {
		const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
		await page.goto(`${BLOG}/${detail.post.slug}`, { waitUntil: "networkidle" });
		const file = path.join(OUT, `post-1440.png`);
		await page.screenshot({ path: file, fullPage: true });
		report.screenshot = file;
		log(`screenshot ${file}`);
	} finally {
		await browser.close();
	}
}

report.spendUsd = await spend();
report.spend = (await api(`${S}/spend`)).body;
writeFileSync(path.join(OUT, "live-smoke.json"), JSON.stringify(report, null, 2));
log(`total spend $${Number(report.spendUsd).toFixed(4)}; report ${path.join(OUT, "live-smoke.json")}`);
