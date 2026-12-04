/**
 * Site containers read their theme live from the engine, and the admin sees
 * whether a site's store is connected (public HTTP seam, in-process).
 */
import type { ReaderProfile, SiteProfileInput, StoreStatusResponse } from "@aeo/contracts";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { siteProfileToken } from "../src/http/internal.ts";
import { createTestEngine, type TestEngine } from "./harness.ts";

const KEY = "k".repeat(48);
let t: TestEngine;
let cookie: string;
beforeAll(async () => {
	t = await createTestEngine({ internalKey: KEY });
	cookie = (await t.login()).cookie;
});
afterAll(() => t.close());

const BEME_LIKE: Partial<SiteProfileInput> = {
	name: "BeMe",
	theme: {
		colours: { background: "#ffffff", text: "#181528", accent: "#fd6029", muted: "#6a6a81", surface: "#f5f5fa" },
		fonts: { heading: "At Hauss", body: "Inter", headingWeight: 500, faces: [{ family: "Inter", url: "/fonts/Inter/Inter-Regular.woff2", weight: 400 }] },
		logo: { text: "BeMe", src: "/brand/icon-wordmark-black.svg", width: 410, height: 119 },
		headerLinks: [{ label: "Pricing", url: "https://bemeapp.ai/#pricing" }],
		headerCta: "signup",
		footerGroups: [{ heading: "Company", links: [{ label: "Contact", href: "mailto:support@bemeapp.ai" }] }],
		legalName: "BeMe Group Limited",
		blog: { title: "Blog", description: "Creator playbooks." },
	},
	callsToAction: [
		{ id: "signup", label: "Get started free", url: "https://bemeapp.ai/signup", placement: "end", title: "Ready?", text: "Go live today." },
		{ label: "Chat with support", url: "https://t.me/BeMeSupportBot", placement: "inline" },
	],
};

async function profileOf(siteId: string, token?: string) {
	return t.request(`/internal/sites/${siteId}/site-profile`, { headers: token ? { authorization: `Bearer ${token}` } : {} });
}

describe("GET /internal/sites/:id/site-profile", () => {
	it("returns the reader theme's profile for the site's own token, and 401 otherwise", async () => {
		const site = await t.createSite({ ...BEME_LIKE, domain: `beme-${Date.now()}.example` });
		expect((await profileOf(site.id)).status).toBe(401);
		const other = await t.createSite();
		expect((await profileOf(site.id, siteProfileToken(KEY, other.id))).status).toBe(401);

		const res = await profileOf(site.id, siteProfileToken(KEY, site.id));
		expect(res.status).toBe(200);
		expect(res.headers.get("cache-control")).toBe("no-store");
		const p = (await res.json()) as ReaderProfile;
		expect(p).toMatchObject({
			siteName: "BeMe",
			domain: site.profile.domain,
			path: "/blog",
			legalName: "BeMe Group Limited",
			logo: { text: "BeMe", src: "/brand/icon-wordmark-black.svg", width: 410, height: 119 },
			colors: { accent: "#fd6029", muted: "#6a6a81", surface: "#f5f5fa" },
			fonts: { heading: "At Hauss", body: "Inter", headingWeight: 500 },
			header: [{ label: "Pricing", href: "https://bemeapp.ai/#pricing" }],
			headerCta: "signup",
			footer: [{ heading: "Company", links: [{ label: "Contact", href: "mailto:support@bemeapp.ai" }] }],
		});
		expect(p.ctas).toEqual([
			{ id: "signup", label: "Get started free", href: "https://bemeapp.ai/signup", title: "Ready?", text: "Go live today." },
			{ id: "chat-with-support", label: "Chat with support", href: "https://t.me/BeMeSupportBot" },
		]);
	});

	it("reflects a colour edit made through the admin API at once", async () => {
		const site = await t.createSite(BEME_LIKE);
		const theme = { ...site.profile.theme, colours: { ...site.profile.theme.colours, accent: "#0055cc" } };
		const patch = await t.request(`/api/sites/${site.id}`, { method: "PATCH", cookie, body: { profile: { theme } } });
		expect(patch.status).toBe(200);
		const p = (await (await profileOf(site.id, siteProfileToken(KEY, site.id))).json()) as ReaderProfile;
		expect(p.colors.accent).toBe("#0055cc");
	});

	it("is off without ENGINE_INTERNAL_KEY", async () => {
		const plain = await createTestEngine();
		try {
			const site = await plain.createSite();
			expect((await plain.request(`/internal/sites/${site.id}/site-profile`, { headers: { authorization: `Bearer ${siteProfileToken(KEY, site.id)}` } })).status).toBe(404);
		} finally {
			await plain.close();
		}
	});
});

describe("theme edits the blog could not render are refused", () => {
	it("400 with the contrast problem; the stored theme is unchanged", async () => {
		const site = await t.createSite();
		const theme = { ...site.profile.theme, colours: { ...site.profile.theme.colours, text: "#dddddd" } };
		const res = await t.request(`/api/sites/${site.id}`, { method: "PATCH", cookie, body: { profile: { theme } } });
		expect(res.status).toBe(400);
		const body = (await res.json()) as { error: { details: { path: string[]; message: string }[] } };
		expect(body.error.details[0]!.path).toEqual(["theme", "colours", "text"]);
		expect((await t.engine.sites.get(site.id)).profile.theme.colours.text).toBe("#111111");
	});
});

describe("GET /api/sites/:id/store/status", () => {
	const status = async (siteId: string) => {
		const res = await t.request(`/api/sites/${siteId}/store/status`, { cookie });
		expect(res.status).toBe(200);
		return (await res.json()) as StoreStatusResponse;
	};

	it("not_provisioned, then unreachable, then connected", async () => {
		const seen: string[] = [];
		const server = createServer((req, res) => {
			seen.push(String(req.headers.authorization));
			res.writeHead(req.headers.authorization === "Bearer ec_pat_good" ? 200 : 401, { "content-type": "application/json" });
			res.end('{"success":true,"data":{"items":[]}}');
		});
		await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
		const port = (server.address() as AddressInfo).port;
		try {
			const site = await t.createSite();
			expect(await status(site.id)).toMatchObject({ status: "not_provisioned", baseUrl: null, hasToken: false });

			await t.engine.sites.update(site.id, { store: { kind: "emdash", baseUrl: `http://127.0.0.1:${port}/s/x`, viewBaseUrl: null } }, "test");
			await t.engine.secrets.forSite(site.id).put("emdash-author-token", "ec_pat_bad");
			expect(await status(site.id)).toMatchObject({ status: "unreachable", hasToken: true, detail: expect.stringContaining("401") });

			await t.engine.secrets.forSite(site.id).put("emdash-author-token", "ec_pat_good");
			const ok = await status(site.id);
			expect(ok).toMatchObject({ status: "connected", detail: null });
			expect(JSON.stringify(ok)).not.toContain("ec_pat_good");

			await t.engine.sites.update(site.id, { store: { kind: "emdash", baseUrl: "http://127.0.0.1:1/s/x", viewBaseUrl: null } }, "test");
			expect(await status(site.id)).toMatchObject({ status: "unreachable", detail: expect.stringContaining("did not answer") });
		} finally {
			server.close();
		}
	});
});
