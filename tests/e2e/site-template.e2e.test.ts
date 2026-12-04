// The reader theme (apps/site) at the public HTTP seam. Everything is fetched
// through the client stand-ins (bemeapp.ai/blog/* -> engine edge -> the site's
// EmDash), as a reader or crawler would. The global setup (demo-setup.ts)
// publishes the sample posts through each site's REST API with an Author token.
// Needs the demo stack: `pnpm demo:up`, then `pnpm test:demo`.
import { readFileSync, writeFileSync } from "node:fs";

import { afterAll, describe, expect, inject, it } from "vitest";

import { DEMO_SITES, SITE_B_LIVE_PROFILE } from "../../infra/demo/scripts/demo-sites.ts";
import { BEME_POSTS } from "../../infra/demo/scripts/sample-posts.ts";
import { canonicalOf, get, jsonLdNodes, ogUrlOf, rawGet, rootRelativeUrls, sitemapLocs } from "./http.js";

const published = inject("demoPosts");
const beme = DEMO_SITES.beme;
const siteB = DEMO_SITES.b;
const FORGED = "evil.example";
const forged = { "X-Forwarded-Host": FORGED, "X-Forwarded-Proto": "http" };

/** Template -> the JSON-LD types its sample post must carry. */
const EXPECTED_TYPES: Record<string, string[]> = {
	answer: ["BlogPosting", "BreadcrumbList", "FAQPage"],
	howto: ["BlogPosting", "BreadcrumbList", "FAQPage", "HowTo"],
	compare: ["BlogPosting", "BreadcrumbList", "FAQPage"],
	glossary: ["BlogPosting", "BreadcrumbList", "FAQPage", "DefinedTerm"],
	best: ["BlogPosting", "BreadcrumbList", "FAQPage", "ItemList"],
	stats: ["BlogPosting", "BreadcrumbList", "FAQPage"],
};

const decode = (html: string) =>
	html.replaceAll("&amp;", "&").replaceAll("&#39;", "'").replaceAll("&quot;", '"').replaceAll("&lt;", "<").replaceAll("&gt;", ">");

/** Text of the first element with this class. */
function textOfClass(html: string, className: string): string | undefined {
	const match = new RegExp(`<(\\w+)\\b[^>]*class="[^"]*\\b${className}\\b[^"]*"[^>]*>([\\s\\S]*?)</\\1>`).exec(html);
	return match ? decode(match[2].replace(/<[^>]+>/g, "")).trim() : undefined;
}

function headingLevels(html: string): number[] {
	return [...html.matchAll(/<h([1-6])\b/g)].map((match) => Number(match[1]));
}

function scriptTags(html: string): string[] {
	return [...html.matchAll(/<script\b[^>]*>/g)].map((match) => match[0]);
}

function allUrls(value: unknown, out: string[] = []): string[] {
	if (typeof value === "string" && /^https?:\/\//.test(value)) out.push(value);
	else if (Array.isArray(value)) value.forEach((item) => allUrls(item, out));
	else if (value && typeof value === "object") Object.values(value).forEach((item) => allUrls(item, out));
	return out;
}

async function sitemapPostUrls(site: typeof beme): Promise<string[]> {
	const index = await get(`${site.clientUrl}/blog/sitemap.xml`);
	expect(index.status).toBe(200);
	const urls: string[] = [];
	for (const loc of sitemapLocs(index.body)) {
		expect(loc.startsWith(`${site.origin}/blog/`), loc).toBe(true);
		const child = await get(`${site.clientUrl}${loc.slice(site.origin.length)}`);
		if (child.status === 200) urls.push(...sitemapLocs(child.body));
	}
	return urls;
}

describe("each template renders server-side, answer first, with its JSON-LD", () => {
	it("published one sample post per template", () => {
		const templates = BEME_POSTS.map((post) => post.data.template);
		expect(new Set(templates)).toEqual(new Set(Object.keys(EXPECTED_TYPES)));
		expect(published.beme).toEqual(BEME_POSTS.map((post) => post.slug));
	});

	for (const post of BEME_POSTS) {
		const template = String(post.data.template);
		describe(`${template}: /blog/${post.slug}`, () => {
			it("returns server-rendered HTML with the title and the answer before everything else", async () => {
				const page = await get(`${beme.clientUrl}/blog/${post.slug}`);
				expect(page.status).toBe(200);
				expect(page.contentType).toContain("text/html");
				const article = /<article\b[^>]*>([\s\S]*?)<\/article>/.exec(page.body)?.[1] ?? "";
				expect(article, "post is inside <article>").not.toBe("");
				expect(decode(/<h1>([\s\S]*?)<\/h1>/.exec(article)?.[1] ?? "")).toBe(post.data.title);
				expect(textOfClass(article, "answer")).toBe(post.data.answer);
				const words = String(post.data.answer).split(/\s+/).length;
				expect(words).toBeGreaterThanOrEqual(40);
				expect(words).toBeLessThanOrEqual(60);
				// The answer comes straight after the post header: before the body, FAQ, sources and CTA.
				const answerAt = article.indexOf('class="answer"');
				for (const later of ['class="prose"', 'class="faq"', 'class="sources"', 'class="cta"']) {
					const at = article.indexOf(later);
					if (at !== -1) expect(answerAt, later).toBeLessThan(at);
				}
				expect(article.indexOf("</header>")).toBeLessThan(answerAt);
			});

			it("renders the template's structure, FAQ, sources and call to action", async () => {
				const { body } = await get(`${beme.clientUrl}/blog/${post.slug}`);
				const structure: Record<string, string> = {
					answer: 'class="callout callout--takeaway"',
					howto: 'class="steps"',
					compare: 'class="comparison"',
					glossary: 'class="definition"',
					best: 'class="ranking"',
					stats: 'class="stats"',
				};
				expect(body).toContain(structure[template]);
				expect(body).toContain('id="faq-heading"');
				expect(body).toContain('id="sources-heading"');
				expect(body).toMatch(/<aside class="cta"[^>]*>[\s\S]*?<a class="button" href="\/signup">Get started free<\/a>/);
			});

			it("carries valid JSON-LD with the template's types, all on the client domain", async () => {
				const { body } = await get(`${beme.clientUrl}/blog/${post.slug}`);
				const nodes = jsonLdNodes(body); // throws if any block is not valid JSON
				const types = nodes.map((node) => node["@type"]);
				for (const type of EXPECTED_TYPES[template]) expect(types, type).toContain(type);
				const article = nodes.find((node) => node["@type"] === "BlogPosting");
				expect(article.url).toBe(`${beme.origin}/blog/${post.slug}`);
				expect(article.headline).toBe(post.data.title);
				expect(article.datePublished).toMatch(/^\d{4}-\d{2}-\d{2}T/);
				expect(article.citation.length).toBeGreaterThan(0);
				const ownUrls = allUrls(nodes).filter((url) => !url.startsWith("https://schema.org/"));
				for (const url of ownUrls) expect(url.startsWith(`${beme.origin}/`), url).toBe(true);
				if (template === "howto") {
					const howto = nodes.find((node) => node["@type"] === "HowTo");
					expect(howto.step).toHaveLength(5);
					expect(howto.step[0]).toMatchObject({ "@type": "HowToStep", position: 1, name: "Open your profile settings" });
				}
				if (template === "glossary") {
					expect(nodes.find((node) => node["@type"] === "DefinedTerm")).toMatchObject({ name: "Persona name" });
				}
				if (template === "best") {
					expect(nodes.find((node) => node["@type"] === "ItemList").itemListElement).toHaveLength(5);
				}
				if (template === "stats") {
					expect(allUrls(article.citation)).toContain("https://bemeapp.ai/");
				}
				const faq = nodes.find((node) => node["@type"] === "FAQPage");
				expect(faq.mainEntity).toHaveLength((post.data.faq as unknown[]).length);
			});

			it("has one h1, no skipped heading levels, and landmarks", async () => {
				const { body } = await get(`${beme.clientUrl}/blog/${post.slug}`);
				const levels = headingLevels(body);
				expect(levels.filter((level) => level === 1)).toHaveLength(1);
				expect(levels[0]).toBe(1);
				levels.forEach((level, index) => {
					if (index > 0) expect(level, `heading ${index}`).toBeLessThanOrEqual(levels[index - 1] + 1);
				});
				expect(body).toMatch(/<html lang="en">/);
				for (const landmark of ["<header", "<nav", "<main", "<footer"]) expect(body).toContain(landmark);
			});
		});
	}
});

describe("head tags come from site config, not request headers", () => {
	const post = BEME_POSTS[0];
	const url = `${beme.origin}/blog/${post.slug}`;

	it("prints canonical, og:url, robots and social tags on the client domain", async () => {
		const { body } = await get(`${beme.clientUrl}/blog/${post.slug}`);
		expect(canonicalOf(body)).toBe(url);
		expect(ogUrlOf(body)).toBe(url);
		expect(body).toMatch(/<meta name="robots" content="index, follow[^"]*">/);
		expect(body).toContain('<meta property="og:type" content="article">');
		expect(body).toContain('<meta property="og:site_name" content="BeMe">');
		expect(body).toContain('<meta name="twitter:card" content="summary">');
		expect(body).toContain(`<title>${post.data.title} | BeMe</title>`);
	});

	it("keeps canonical and JSON-LD on bemeapp.ai under a forged Host and X-Forwarded-Host", async () => {
		const page = await rawGet(`${beme.clientUrl}/blog/${post.slug}`, { Host: FORGED, ...forged });
		expect(page.status).toBe(200);
		expect(canonicalOf(page.body)).toBe(url);
		expect(ogUrlOf(page.body)).toBe(url);
		expect(page.body).not.toContain(FORGED);
		for (const found of allUrls(jsonLdNodes(page.body)).filter((u) => !u.startsWith("https://schema.org/"))) {
			expect(found.startsWith(`${beme.origin}/`), found).toBe(true);
		}
	});

	it("uses site B's own domain for site B", async () => {
		const page = await get(`${siteB.clientUrl}/blog/${published.b[0]}`, forged);
		expect(canonicalOf(page.body)).toBe(`${siteB.origin}/blog/${published.b[0]}`);
	});
});

describe("blog index, sitemap and 404", () => {
	it("lists every published post on the index, newest first, with Blog JSON-LD", async () => {
		const index = await get(`${beme.clientUrl}/blog/`);
		expect(index.status).toBe(200);
		for (const slug of published.beme) expect(index.body).toContain(`href="/blog/${slug}"`);
		expect(canonicalOf(index.body)).toBe(`${beme.origin}/blog/`);
		const blog = jsonLdNodes(index.body).find((node) => node["@type"] === "Blog");
		expect(blog.blogPost.map((item: { url: string }) => item.url)).toEqual(
			expect.arrayContaining(published.beme.map((slug) => `${beme.origin}/blog/${slug}`)),
		);
	});

	it("lists the published sample posts in the sitemap with client-domain URLs", async () => {
		const urls = await sitemapPostUrls(beme);
		for (const slug of published.beme) expect(urls).toContain(`${beme.origin}/blog/${slug}`);
		expect(urls.some((url) => url.includes(published.b[0]))).toBe(false);
	});

	it("returns a themed, noindex 404 for an unknown post", async () => {
		const page = await get(`${beme.clientUrl}/blog/no-such-post`);
		expect(page.status).toBe(404);
		expect(page.body).toContain("<h1>Page not found</h1>");
		expect(page.body).toContain('<meta name="robots" content="noindex, follow">');
		expect(page.body).toContain("--c-accent:#fd6029");
	});

	it("leaves the rest of the client site to the client", async () => {
		const home = await get(`${beme.clientUrl}/`);
		expect(home.body).toContain("bemeapp.ai stand-in");
	});
});

describe("one image, two looks: the theme comes from each site profile", () => {
	it("renders BeMe and site B with their own colours, fonts, logo, header and CTA", async () => {
		const a = (await get(`${beme.clientUrl}/blog/${published.beme[0]}`)).body;
		const b = (await get(`${siteB.clientUrl}/blog/${published.b[0]}`)).body;
		expect(a).toContain("--c-accent:#fd6029");
		expect(a).toContain("--c-text:#181528");
		expect(a).toContain('font-family:"At Hauss"');
		expect(a).toMatch(/<img src="\/brand\/icon-wordmark-black\.svg" alt="BeMe"/);
		expect(a).toContain('href="/#pricing"');
		expect(b).toContain("--c-accent:#1f6f5c");
		expect(b).toContain("--c-bg:#fbfaf7");
		expect(b).toContain('<span class="logo__text">Northwind Ledger</span>');
		expect(b).toContain(">Start a free trial</a>");
		expect(b).not.toContain("At Hauss");
		expect(b).not.toContain("#fd6029");
	});

	it("serves the same build to both sites (identical stylesheet asset)", async () => {
		const a = (await get(`${beme.clientUrl}/blog/`)).body;
		const b = (await get(`${siteB.clientUrl}/blog/`)).body;
		const css = (html: string) => rootRelativeUrls(html).filter((url) => /^\/blog\/_astro\/.+\.css$/.test(url));
		expect(css(a)).toHaveLength(1);
		expect(css(b)).toEqual(css(a));
		const asset = await get(`${beme.clientUrl}${css(a)[0]}`);
		expect(asset.status).toBe(200);
		expect(asset.contentType).toContain("text/css");
	});

	describe("a theme edit at SITE_PROFILE_URL shows without a restart", () => {
		const original = readFileSync(SITE_B_LIVE_PROFILE, "utf8");
		afterAll(() => writeFileSync(SITE_B_LIVE_PROFILE, original));

		async function indexTitleEventually(expected: string): Promise<void> {
			const deadline = Date.now() + 15_000;
			let last = "";
			while (Date.now() < deadline) {
				last = (await get(`${siteB.clientUrl}/blog/`)).body;
				if (last.includes(`<h1>${expected}</h1>`)) return;
				await new Promise((resolve) => setTimeout(resolve, 500));
			}
			throw new Error(`index never showed <h1>${expected}</h1>`);
		}

		it("picks up an edited profile, and keeps the last good one when the endpoint serves an invalid profile", async () => {
			const edited = JSON.parse(original);
			edited.blog.title = "Field notes";
			writeFileSync(SITE_B_LIVE_PROFILE, JSON.stringify(edited));
			await indexTitleEventually("Field notes");

			writeFileSync(SITE_B_LIVE_PROFILE, JSON.stringify({ ...edited, colors: { ...edited.colors, accent: "red" } }));
			await new Promise((resolve) => setTimeout(resolve, 4_000));
			const page = await get(`${siteB.clientUrl}/blog/`);
			expect(page.status).toBe(200);
			expect(page.body).toContain("<h1>Field notes</h1>");
			expect(page.body).toContain("--c-accent:#1f6f5c");

			writeFileSync(SITE_B_LIVE_PROFILE, original);
			await indexTitleEventually(JSON.parse(original).blog.title);
		});
	});
});

describe("no client-side JavaScript, and EmDash stays off the client domain", () => {
	it("has no <script> other than JSON-LD on any reader page", async () => {
		const pages = [
			...published.beme.map((slug) => `${beme.clientUrl}/blog/${slug}`),
			`${beme.clientUrl}/blog/`,
			`${beme.clientUrl}/blog/no-such-post`,
			`${siteB.clientUrl}/blog/${published.b[0]}`,
		];
		for (const url of pages) {
			const { body } = await get(url);
			for (const tag of scriptTags(body)) expect(tag, url).toBe('<script type="application/ld+json">');
			expect(body, url).not.toMatch(/\son[a-z]+=/i);
		}
	});

	it("blocks /blog/_emdash* (admin and API) at the edge, in any case", async () => {
		for (const path of [
			"/blog/_emdash/admin",
			"/blog/_emdash/api/health",
			"/blog/_emdash/api/content/posts",
			"/blog/_EMDASH/api/health",
			"/BLOG/_emdash/admin",
		]) {
			const response = await get(`${beme.clientUrl}${path}`);
			// Blocked at the edge (404), or not routed to the engine at all (the client's own app).
			expect(response.status === 404 || response.body.includes("stand-in"), `${path} -> ${response.status}`).toBe(true);
			expect(response.body, path).not.toMatch(/emdash/i);
		}
	});
});
