// M0 EmDash spike: the public HTTP seam (spec "Public HTTP seam", issue #3).
// Everything a reader or crawler sees is fetched through the stand-in client
// proxy (client-host/blog/* -> engine edge /s/{site}/blog/* -> site's EmDash).
// The agent's writes go to each site's REST API through the engine's internal
// listener (/s/{site}/_emdash/api/*), never through a client domain.
import { randomBytes } from "node:crypto";

import { beforeAll, describe, expect, inject, it } from "vitest";

import {
	api,
	canonicalOf,
	get,
	jsonLdNodes,
	ogUrlOf,
	paragraph,
	rawGet,
	rootRelativeUrls,
	sitemapPostUrls,
} from "./http.js";
import { SITES, type SiteKey } from "./spike-config.js";

const tokens = inject("spikeTokens");
const siteA = SITES.a;
const siteB = SITES.b;
const run = randomBytes(4).toString("hex");

const FORGED = "evil.example";
const forgedForwarded = { "X-Forwarded-Host": FORGED, "X-Forwarded-Proto": "http" };

interface Fixture {
	id: string;
	slug: string;
	title: string;
	summary: string;
	faq: { question: string; answer: string }[];
	url: string;
}

async function createPublishedPost(key: SiteKey, slug: string): Promise<Fixture> {
	const site = SITES[key];
	const title = `What is an AI answer engine? (${key.toUpperCase()} ${run})`;
	const summary =
		"An AI answer engine replies to a question with a written answer and cites the pages it used, instead of returning a list of links.";
	const faq = [
		{ question: "Do answer engines run JavaScript?", answer: "Most AI crawlers read server-rendered HTML only." },
		{ question: "Where do posts live?", answer: "On the client's own domain, under the site path." },
	];
	const created = await api(site, tokens[key].author, "POST", "/content/posts", {
		slug,
		data: { title, summary, body: paragraph("Server-rendered body text."), faq },
	});
	expect(created.status, JSON.stringify(created.json)).toBe(201);
	const id: string = created.json.data.item.id;
	const published = await api(site, tokens[key].author, "POST", `/content/posts/${id}/publish`);
	expect(published.status, JSON.stringify(published.json)).toBe(200);
	return { id, slug, title, summary, faq, url: `${site.origin}/blog/${slug}` };
}

let postA: Fixture;
let postB: Fixture;

beforeAll(async () => {
	postA = await createPublishedPost("a", `answer-engines-a-${run}`);
	postB = await createPublishedPost("b", `answer-engines-b-${run}`);
});

describe("check 2: served under the site path behind the rewrite", () => {
	it("serves the post as server-rendered HTML at client-host/blog/{slug}", async () => {
		const page = await get(`${siteA.clientUrl}/blog/${postA.slug}`);
		expect(page.status).toBe(200);
		expect(page.contentType).toContain("text/html");
		expect(page.body).toContain(`<h1>${postA.title}</h1>`);
		expect(page.body).toContain(postA.summary);
		expect(page.body).toContain("Server-rendered body text.");
	});

	it("links the post from the blog index with a /blog link", async () => {
		const index = await get(`${siteA.clientUrl}/blog/`);
		expect(index.status).toBe(200);
		expect(index.body).toContain(`href="/blog/${postA.slug}"`);
	});

	it("keeps every link and asset under /blog and they load through the rewrite", async () => {
		const page = await get(`${siteA.clientUrl}/blog/${postA.slug}`);
		const urls = rootRelativeUrls(page.body);
		expect(urls.length).toBeGreaterThan(0);
		for (const url of urls) expect(url.startsWith("/blog/") || url === "/blog").toBe(true);

		const stylesheet = urls.find((url) => url.startsWith("/blog/_astro/") && url.endsWith(".css"));
		expect(stylesheet, "page should link a built stylesheet").toBeDefined();
		for (const url of urls) {
			const asset = await get(`${siteA.clientUrl}${url}`);
			expect(asset.status, url).toBe(200);
		}
		const css = await get(`${siteA.clientUrl}${stylesheet}`);
		expect(css.contentType).toContain("text/css");
	});

	it("returns 404 for an unknown post and leaves the rest of the client site alone", async () => {
		expect((await get(`${siteA.clientUrl}/blog/no-such-post-${run}`)).status).toBe(404);
		const clientHome = await get(`${siteA.clientUrl}/`);
		expect(clientHome.body).toBe("Client A app");
	});

	it("keeps each site's posts on its own client domain", async () => {
		expect((await get(`${siteB.clientUrl}/blog/${postB.slug}`)).status).toBe(200);
		expect((await get(`${siteB.clientUrl}/blog/${postA.slug}`)).status).toBe(404);
		expect((await get(`${siteA.clientUrl}/blog/${postB.slug}`)).status).toBe(404);
	});
});

describe("check 3: canonical URL comes from site config, not request headers", () => {
	it("prints the client-domain canonical and og:url", async () => {
		const page = await get(`${siteA.clientUrl}/blog/${postA.slug}`);
		expect(canonicalOf(page.body)).toBe(postA.url);
		expect(ogUrlOf(page.body)).toBe(postA.url);
	});

	it("ignores a forged X-Forwarded-Host", async () => {
		const page = await get(`${siteA.clientUrl}/blog/${postA.slug}`, forgedForwarded);
		expect(page.status).toBe(200);
		expect(canonicalOf(page.body)).toBe(postA.url);
		expect(ogUrlOf(page.body)).toBe(postA.url);
		expect(page.body).not.toContain(FORGED);
	});

	it("ignores a forged Host header", async () => {
		const page = await rawGet(`${siteA.clientUrl}/blog/${postA.slug}`, { Host: FORGED, ...forgedForwarded });
		expect(page.status).toBe(200);
		expect(canonicalOf(page.body)).toBe(postA.url);
		expect(page.body).not.toContain(FORGED);
	});

	it("control: the forged headers really reach the renderer", async () => {
		// Without this, the two tests above could pass only because a proxy dropped the headers.
		const seen = await rawGet(`${siteA.clientUrl}/blog/spike-debug/request`, { Host: FORGED, ...forgedForwarded });
		expect(seen.status).toBe(200);
		const echo = JSON.parse(seen.body);
		expect(echo.host).toBe(FORGED);
		expect(echo.xForwardedHost).toBe(FORGED);
	});

	it("uses each site's own client domain", async () => {
		const page = await get(`${siteB.clientUrl}/blog/${postB.slug}`, forgedForwarded);
		expect(canonicalOf(page.body)).toBe(postB.url);
	});
});

describe("check 4: custom JSON-LD (Article and FAQPage)", () => {
	it("outputs an Article with client-domain URLs", async () => {
		const page = await get(`${siteA.clientUrl}/blog/${postA.slug}`);
		const article = jsonLdNodes(page.body).find((node) => node["@type"] === "Article");
		expect(article).toMatchObject({
			headline: postA.title,
			description: postA.summary,
			url: postA.url,
			mainEntityOfPage: postA.url,
			publisher: { "@type": "Organization", url: siteA.origin },
		});
		expect(Number.isNaN(Date.parse(article.datePublished))).toBe(false);
	});

	it("outputs an FAQPage from the post's FAQ field", async () => {
		const page = await get(`${siteA.clientUrl}/blog/${postA.slug}`);
		const faqPage = jsonLdNodes(page.body).find((node) => node["@type"] === "FAQPage");
		expect(faqPage?.url).toBe(postA.url);
		expect(faqPage?.mainEntity).toEqual(
			postA.faq.map((item) => ({
				"@type": "Question",
				name: item.question,
				acceptedAnswer: { "@type": "Answer", text: item.answer },
			})),
		);
	});

	it("keeps JSON-LD URLs on the client domain under forged headers", async () => {
		const page = await rawGet(`${siteA.clientUrl}/blog/${postA.slug}`, { Host: FORGED, ...forgedForwarded });
		const nodes = jsonLdNodes(page.body);
		expect(nodes.length).toBe(2);
		expect(JSON.stringify(nodes)).not.toContain(FORGED);
		for (const node of nodes) expect(node.url).toBe(postA.url);
	});
});

describe("check 5: sitemap through the rewrite", () => {
	it("lists live posts with client-domain URLs at /blog/sitemap.xml", async () => {
		const { indexLocs, postLocs } = await sitemapPostUrls(siteA);
		expect(indexLocs).toContain(`${siteA.origin}/blog/sitemap-posts.xml`);
		expect(postLocs).toContain(postA.url);
		for (const loc of postLocs) expect(loc.startsWith(`${siteA.origin}/blog/`)).toBe(true);
	});

	it("keeps sitemap URLs on the client domain under forged headers", async () => {
		const index = await rawGet(`${siteA.clientUrl}/blog/sitemap.xml`, { Host: FORGED, ...forgedForwarded });
		expect(index.status).toBe(200);
		expect(index.body).not.toContain(FORGED);
		const { postLocs } = await sitemapPostUrls(siteA, forgedForwarded);
		expect(postLocs).toContain(postA.url);
		expect(postLocs.join(" ")).not.toContain(FORGED);
	});

	it("lists only the site's own posts", async () => {
		const { postLocs } = await sitemapPostUrls(siteB);
		expect(postLocs).toContain(postB.url);
		expect(postLocs).not.toContain(postA.url);
		expect(postLocs.every((loc) => loc.startsWith(`${siteB.origin}/blog/`))).toBe(true);
	});
});

describe("check 6: the agent writes with an Author token over REST", () => {
	it("creates, updates, publishes and unpublishes a post; the public page and sitemap follow", async () => {
		const token = tokens.a.author;
		const slug = `agent-lifecycle-${run}`;
		const url = `${siteA.origin}/blog/${slug}`;
		const page = () => get(`${siteA.clientUrl}/blog/${slug}`);

		const created = await api(siteA, token, "POST", "/content/posts", {
			slug,
			data: { title: "Draft title", summary: "Draft answer.", body: paragraph("Draft body.") },
		});
		expect(created.status, JSON.stringify(created.json)).toBe(201);
		expect(created.json.data.item.status).toBe("draft");
		const id: string = created.json.data.item.id;
		expect((await page()).status, "a draft is not public").toBe(404);

		const updated = await api(siteA, token, "PUT", `/content/posts/${id}`, {
			data: { title: "Published title", summary: "Updated answer." },
		});
		expect(updated.status, JSON.stringify(updated.json)).toBe(200);

		const published = await api(siteA, token, "POST", `/content/posts/${id}/publish`);
		expect(published.status, JSON.stringify(published.json)).toBe(200);
		const live = await page();
		expect(live.status).toBe(200);
		expect(live.body).toContain("<h1>Published title</h1>");
		expect(canonicalOf(live.body)).toBe(url);
		expect((await sitemapPostUrls(siteA)).postLocs).toContain(url);

		const unpublished = await api(siteA, token, "POST", `/content/posts/${id}/unpublish`);
		expect(unpublished.status, JSON.stringify(unpublished.json)).toBe(200);
		expect((await page()).status).toBe(404);
		expect((await sitemapPostUrls(siteA)).postLocs).not.toContain(url);
	});
});

describe("check 7: least privilege", () => {
	// Admin actions an Author must never perform.
	const adminActions = (postId: string): [string, string, unknown?][] => [
		["GET", "/settings"],
		["POST", "/settings", { title: "Hijacked" }],
		["GET", "/schema/collections"],
		["POST", "/schema/collections", { slug: "hijack", label: "Hijack" }],
		["GET", "/admin/users"],
		["GET", "/admin/api-tokens"],
		["POST", "/admin/api-tokens", { name: "escalate", scopes: ["admin"] }],
		["POST", "/auth/invite", { email: "intruder@example.test", role: 50 }],
		["DELETE", `/content/posts/${postId}/permanent`],
	];

	it("control: the admin token can perform the admin reads", async () => {
		expect((await api(siteA, tokens.a.admin, "GET", "/settings")).status).toBe(200);
		expect((await api(siteA, tokens.a.admin, "GET", "/admin/users")).status).toBe(200);
		expect((await api(siteA, tokens.a.admin, "GET", "/schema/collections")).status).toBe(200);
	});

	it("refuses admin actions to the Author token (scope and role)", async () => {
		for (const [method, path, body] of adminActions(postA.id)) {
			const result = await api(siteA, tokens.a.author, method, path, body);
			expect(result.status, `${method} ${path}: ${JSON.stringify(result.json)}`).toBe(403);
		}
	});

	it("refuses admin actions to an Author even when the token holds every scope (role check)", async () => {
		for (const [method, path, body] of adminActions(postA.id)) {
			const result = await api(siteA, tokens.a.authorAllScopes, method, path, body);
			expect(result.status, `${method} ${path}: ${JSON.stringify(result.json)}`).toBe(403);
			expect(result.json?.error?.code, `${method} ${path}`).not.toBe("INSUFFICIENT_SCOPE");
		}
	});

	it("lets the Author edit only its own posts", async () => {
		const adminPost = await api(siteA, tokens.a.admin, "POST", "/content/posts", {
			slug: `operator-post-${run}`,
			data: { title: "Operator post" },
		});
		expect(adminPost.status).toBe(201);
		const otherId: string = adminPost.json.data.item.id;
		const edit = await api(siteA, tokens.a.author, "PUT", `/content/posts/${otherId}`, {
			data: { title: "Defaced" },
		});
		expect(edit.status).toBe(403);
		const publish = await api(siteA, tokens.a.author, "POST", `/content/posts/${otherId}/publish`);
		expect(publish.status).toBe(403);
		const trash = await api(siteA, tokens.a.author, "DELETE", `/content/posts/${otherId}`);
		expect(trash.status).toBe(403);
	});

	it("refuses site A's tokens on site B", async () => {
		const create = await api(siteB, tokens.a.author, "POST", "/content/posts", {
			slug: `cross-site-${run}`,
			data: { title: "Cross-site write" },
		});
		expect(create.status).toBe(401);
		const edit = await api(siteB, tokens.a.author, "PUT", `/content/posts/${postB.id}`, {
			data: { title: "Defaced by site A" },
		});
		expect(edit.status).toBe(401);
		const unpublish = await api(siteB, tokens.a.author, "POST", `/content/posts/${postB.id}/unpublish`);
		expect(unpublish.status).toBe(401);
		expect((await api(siteB, tokens.a.admin, "GET", "/settings")).status).toBe(401);

		const pageB = await get(`${siteB.clientUrl}/blog/${postB.slug}`);
		expect(pageB.status).toBe(200);
		expect(pageB.body).toContain(`<h1>${postB.title}</h1>`);
	});

	it("never exposes EmDash's admin or API on a client domain", async () => {
		const notEmDash = (body: string) => {
			expect(body).not.toContain('"product":"emdash"');
			expect(body).not.toContain("_emdash/admin");
		};
		for (const path of [
			"/_emdash/api/health",
			"/_emdash/admin",
			"/blog/_emdash/api/health",
			"/blog/_emdash/admin",
			"/blog/_emdash/api/settings",
			"/blog/_EMDASH/api/health",
			"/BLOG/_emdash/api/health",
		]) {
			const response = await get(`${siteA.clientUrl}${path}`, { Authorization: `Bearer ${tokens.a.admin}` });
			expect(response.status === 404 || response.body === "Client A app", path).toBe(true);
			notEmDash(response.body);
		}
		for (const rawPath of [
			"/blog/%2e%2e/_emdash/api/health",
			"/blog/../_emdash/api/health",
			"/blog/%2E%2E%2F_emdash/api/health",
			"/blog//_emdash/api/health",
			"/blog/%5Femdash/api/health",
			"/blog/;/_emdash/api/health",
			"/blog%2f_emdash/api/health",
		]) {
			const response = await rawGet(siteA.clientUrl, {}, rawPath);
			notEmDash(response.body);
		}
	});
});
