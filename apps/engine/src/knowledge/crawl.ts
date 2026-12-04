import { CrawlInputSchema, type Site } from "@aeo/contracts";
import { createHash } from "node:crypto";
import { EngineError } from "../errors.ts";
import { DEFAULT_SCHEDULES } from "../jobs/schedules.ts";
import { defineJob, type JobContext } from "../jobs/types.ts";
import { chunkBlocks } from "./chunk.ts";
import { extractPage, type ExtractedPage } from "./html.ts";
import { CRAWLER_TOKEN, knowledgePorts } from "./ports.ts";
import { embedPending } from "./retrieve.ts";
import { ALLOW_ALL, parseRobots, type Robots } from "./robots.ts";
import { queueFollowUps } from "./follow-up.ts";
import type { Renderer } from "./renderer.ts";

/** Static HTML with less readable text than this is rendered in the sidecar browser. */
export const MIN_STATIC_TEXT = 250;
const MAX_BODY_BYTES = 3 * 1024 * 1024;
const MAX_SITEMAP_URLS = 2000;
const FETCH_TIMEOUT_MS = 15_000;
const SKIP_EXT = /\.(?:pdf|png|jpe?g|gif|webp|avif|svg|ico|css|js|mjs|json|xml|txt|zip|gz|tar|mp4|webm|mov|mp3|wav|woff2?|ttf|otf|eot|apk|dmg|exe|csv|xlsx?|docx?|pptx?)$/i;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const sha = (s: string) => createHash("sha256").update(s).digest("hex").slice(0, 16);

/** Same site: same host and port, or the host with/without `www.`. Scheme may differ (http → https). */
function sameSite(u: URL, host: string): boolean {
	const strip = (h: string) => h.toLowerCase().replace(/^www\./, "");
	return strip(u.host) === strip(host);
}

function normalise(raw: string): string | null {
	try {
		const u = new URL(raw);
		u.hash = "";
		for (const k of [...u.searchParams.keys()]) if (/^(utm_|fbclid|gclid|ref$)/i.test(k)) u.searchParams.delete(k);
		u.pathname = u.pathname.replace(/\/index\.html?$/i, "/");
		return u.toString();
	} catch {
		return null;
	}
}

interface Fetched {
	status: number;
	url: string;
	contentType: string;
	body: string;
}

/** GET with a timeout and a body cap; follows up to 5 redirects that stay on the site. */
async function get(url: string, host: string, userAgent: string, accept: string): Promise<Fetched | null> {
	const { fetch } = knowledgePorts();
	let current = url;
	for (let hop = 0; hop < 6; hop++) {
		const res = await fetch(current, {
			redirect: "manual",
			headers: { "user-agent": userAgent, accept },
			signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
		});
		if (res.status >= 300 && res.status < 400 && res.headers.get("location")) {
			await res.body?.cancel().catch(() => {});
			const next = new URL(res.headers.get("location")!, current);
			if (!sameSite(next, host)) return null;
			current = next.toString();
			continue;
		}
		const contentType = res.headers.get("content-type") ?? "";
		const declared = Number(res.headers.get("content-length") ?? 0);
		if (declared > MAX_BODY_BYTES || !res.body) {
			await res.body?.cancel().catch(() => {});
			return { status: res.status, url: current, contentType, body: "" };
		}
		const reader = res.body.getReader();
		const parts: Uint8Array[] = [];
		let size = 0;
		for (;;) {
			const { done, value } = await reader.read();
			if (done) break;
			size += value.byteLength;
			if (size > MAX_BODY_BYTES) {
				await reader.cancel().catch(() => {});
				break;
			}
			parts.push(value);
		}
		return { status: res.status, url: current, contentType, body: Buffer.concat(parts).toString("utf8") };
	}
	return null;
}

async function loadRobots(origin: string, host: string, ua: string): Promise<Robots> {
	try {
		const res = await get(`${origin}/robots.txt`, host, ua, "text/plain");
		// RFC 9309: a server error means "assume disallowed"; a missing file means allowed.
		if (res && res.status >= 500) throw new EngineError("robots_unavailable", "robots.txt returned a server error; not crawling", { retryable: true });
		if (!res || res.status >= 400) return ALLOW_ALL;
		return parseRobots(res.body, CRAWLER_TOKEN);
	} catch (e) {
		if (e instanceof EngineError) throw e;
		return ALLOW_ALL;
	}
}

async function sitemapUrls(start: string[], host: string, ua: string, robots: Robots): Promise<string[]> {
	const out: string[] = [];
	const queue = [...start];
	const seen = new Set<string>();
	while (queue.length && seen.size < 10 && out.length < MAX_SITEMAP_URLS) {
		const url = queue.shift()!;
		if (seen.has(url)) continue;
		seen.add(url);
		let u: URL;
		try {
			u = new URL(url);
		} catch {
			continue;
		}
		if (!sameSite(u, host) || !robots.allowed(u.pathname + u.search)) continue;
		const res = await get(url, host, ua, "application/xml,text/xml").catch(() => null);
		if (!res || res.status !== 200) continue;
		const locs = [...res.body.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/gi)].map((m) => m[1]!.replace(/&amp;/g, "&"));
		if (/<sitemapindex/i.test(res.body)) queue.push(...locs);
		else out.push(...locs);
	}
	return out.slice(0, MAX_SITEMAP_URLS);
}

export interface CrawlOutput {
	startUrl: string;
	pagesFetched: number;
	pagesStored: number;
	chunks: number;
	/** Pages whose static HTML had too little text and were rendered in the browser. */
	rendered: string[];
	renderer: "used" | "unavailable" | "not-configured" | "not-needed";
	skippedByRobots: number;
	errors: { url: string; error: string }[];
	embedded: number;
}

export async function crawlSite(ctx: JobContext<ReturnType<typeof CrawlInputSchema.parse>>): Promise<CrawlOutput> {
	const site: Site = ctx.site;
	const ports = knowledgePorts();
	const input = ctx.input;
	const maxPages = Math.min(input.maxPages ?? site.profile.crawlMaxPages, site.profile.crawlMaxPages);
	const startUrl = normalise(input.startUrl ?? `https://${site.profile.domain}/`);
	if (!startUrl) throw new EngineError("bad_start_url", "the crawl start URL is not valid");
	let host = new URL(startUrl).host;
	const ua = ports.userAgent;

	// robots.txt first: nothing is fetched before we know what is allowed.
	const robots = await loadRobots(new URL(startUrl).origin, host, ua);
	const startPath = new URL(startUrl);
	if (!robots.allowed(startPath.pathname + startPath.search)) throw new EngineError("robots_disallowed", `robots.txt does not allow ${CRAWLER_TOKEN} to read ${startUrl}`);
	// Fetch the start page and follow its redirects to learn the real origin (http → https, apex → www).
	const first = await get(startUrl, host, ua, "text/html").catch((e: Error) => {
		throw new EngineError("site_unreachable", `could not fetch ${startUrl}: ${e.message}`, { retryable: true });
	});
	if (!first) throw new EngineError("site_unreachable", `${startUrl} redirects off the site`);
	const origin = new URL(first.url).origin;
	host = new URL(first.url).host;

	const delayMs = Math.max(input.delayMs, (robots.crawlDelaySec ?? 0) * 1000);
	const sitemaps = robots.sitemaps.length ? robots.sitemaps : [`${origin}/sitemap.xml`];
	const fromSitemaps = await sitemapUrls(sitemaps, host, ua, robots);

	const queue: string[] = [];
	const queued = new Set<string>();
	const push = (raw: string) => {
		const n = normalise(raw);
		if (!n || queued.has(n) || queued.size > 5000) return;
		const u = new URL(n);
		if (!sameSite(u, host) || SKIP_EXT.test(u.pathname)) return;
		queued.add(n);
		queue.push(n);
	};
	push(first.url);
	for (const u of fromSitemaps) push(u);

	let renderer: Renderer | null = null;
	let rendererState: CrawlOutput["renderer"] = "not-needed";
	const out: CrawlOutput = { startUrl, pagesFetched: 0, pagesStored: 0, chunks: 0, rendered: [], renderer: "not-needed", skippedByRobots: 0, errors: [], embedded: 0 };
	const storedRefs = new Set<string>();
	// Text blocks already stored from an earlier page in this crawl (menus, footers, cookie banners).
	const seenBlocks = new Set<string>();
	let prefetched: Fetched | null = first;

	try {
		while (queue.length && out.pagesFetched < maxPages) {
			const url = queue.shift()!;
			const u = new URL(url);
			if (!robots.allowed(u.pathname + u.search)) {
				out.skippedByRobots++;
				continue;
			}
			let res: Fetched | null;
			if (prefetched && prefetched.url === url) {
				res = prefetched;
				prefetched = null;
			} else {
				prefetched = null;
				if (out.pagesFetched > 0 && delayMs > 0) await sleep(delayMs);
				res = await get(url, host, ua, "text/html,application/xhtml+xml").catch((e: Error) => {
					out.errors.push({ url, error: e.message.slice(0, 200) });
					return null;
				});
			}
			out.pagesFetched++;
			if (!res || res.status !== 200 || !/html/i.test(res.contentType)) continue;

			let page: ExtractedPage = extractPage(res.body, res.url);
			let wasRendered = false;
			if (page.textLength < MIN_STATIC_TEXT) {
				if (rendererState === "not-needed") {
					renderer = ports.renderer();
					rendererState = renderer ? "used" : "not-configured";
				}
				if (renderer) {
					const r = await renderer.render(res.url, { userAgent: ua });
					if (r) {
						const rendered = extractPage(r.html, r.finalUrl);
						if (rendered.textLength > page.textLength) {
							page = { ...rendered, canonical: rendered.canonical ?? page.canonical };
							wasRendered = true;
							out.rendered.push(res.url);
						}
					} else if (out.rendered.length === 0) {
						rendererState = "unavailable";
					}
				}
			}
			for (const link of page.links) push(link);

			const canonical = page.canonical && sameSite(new URL(page.canonical), host) ? normalise(page.canonical) : null;
			const ref = canonical ?? normalise(res.url)!;
			if (storedRefs.has(ref)) continue;
			storedRefs.add(ref);

			const blocks = page.blocks.filter((b) => {
				if (b.kind === "heading") return true;
				const key = b.text.toLowerCase();
				if (seenBlocks.has(key)) return false;
				seenBlocks.add(key);
				return true;
			});
			if (page.description && !seenBlocks.has(page.description.toLowerCase())) {
				seenBlocks.add(page.description.toLowerCase());
				blocks.unshift({ kind: "text", text: page.description });
			}
			const chunks = chunkBlocks(blocks, { title: page.title });
			const fetchedAt = ctx.clock.now();
			// Crawled text is stored as data only; it never becomes an instruction.
			await ctx.db.kbChunks.replace(
				{ source: "crawl", sourceRef: ref },
				chunks.map((c, i) => ({
					source: "crawl" as const,
					text: c.text,
					sourceRef: ref,
					fetchedAt,
					meta: { title: page.title, headings: c.headings, part: i + 1, of: chunks.length, rendered: wasRendered, contentHash: sha(c.text), runId: ctx.runId },
				})),
			);
			out.pagesStored++;
			out.chunks += chunks.length;
		}
	} finally {
		await renderer?.close();
	}
	out.renderer = out.rendered.length ? "used" : rendererState;
	out.errors = out.errors.slice(0, 20);
	out.embedded = await embedPending(ctx.db);
	await ctx.db.audit.write({ action: "knowledge.crawled", actor: ctx.actor, runId: ctx.runId, subjectType: "site", subjectId: site.id, detail: { pages: out.pagesStored, chunks: out.chunks, rendered: out.rendered.length } });
	await queueFollowUps(ctx, input.followWith);
	return out;
}

export const crawlJob = defineJob({
	name: "crawl",
	description: "Crawl the site (robots.txt, sitemaps, same-site links; JS pages rendered) into crawl knowledge chunks",
	input: CrawlInputSchema,
	schedule: DEFAULT_SCHEDULES.crawl,
	handler: crawlSite,
});
