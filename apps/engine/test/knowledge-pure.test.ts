// Pure functions complex enough to test on their own (spec: chunking, parsing).
import { describe, expect, it } from "vitest";
import { chunkBlocks, classifyFile, estimateTokens, extractPage, parseRobots, scrubSecrets } from "../src/knowledge/index.ts";

const para = (i: number, words = 60) => ({ kind: "text" as const, text: `Paragraph ${i}. ${"lorem ipsum ".repeat(words / 2).trim()}.` });

describe("chunking", () => {
	it("packs sections into chunks of at most ~500 tokens that carry the title and heading path", () => {
		const blocks = [
			{ kind: "heading" as const, level: 1, text: "Pricing" },
			...Array.from({ length: 12 }, (_, i) => para(i)),
			{ kind: "heading" as const, level: 2, text: "Pro plan" },
			...Array.from({ length: 12 }, (_, i) => para(100 + i)),
		];
		const chunks = chunkBlocks(blocks, { title: "Acme" });
		expect(chunks.length).toBeGreaterThan(2);
		for (const c of chunks) expect(c.tokens).toBeLessThanOrEqual(560);
		expect(chunks.slice(0, -1).every((c) => c.tokens >= 150)).toBe(true);
		expect(chunks[0]!.text.startsWith("Acme › Pricing\n\n")).toBe(true);
		expect(chunks.some((c) => c.text.startsWith("Acme › Pricing › Pro plan\n\n"))).toBe(true);
		// Nothing is lost.
		const all = chunks.map((c) => c.text).join("\n");
		for (let i = 0; i < 12; i++) expect(all).toContain(`Paragraph ${100 + i}.`);
	});

	it("splits one very long paragraph at sentence boundaries", () => {
		const long = Array.from({ length: 80 }, (_, i) => `Sentence number ${i} talks about creator memberships and payouts.`).join(" ");
		const chunks = chunkBlocks([{ kind: "text", text: long }]);
		expect(chunks.length).toBeGreaterThan(1);
		for (const c of chunks) expect(estimateTokens(c.text)).toBeLessThanOrEqual(520);
		expect(chunks.every((c) => /\.$/.test(c.text.trim()))).toBe(true);
	});

	it("merges short sections instead of emitting tiny chunks", () => {
		const blocks = ["A", "B", "C"].flatMap((h) => [{ kind: "heading" as const, level: 2, text: h }, { kind: "text" as const, text: `About ${h}: short text.` }]);
		const chunks = chunkBlocks(blocks);
		expect(chunks).toHaveLength(1);
		expect(chunks[0]!.text).toContain("## B");
	});
});

describe("page extraction", () => {
	it("reads the main content, skipping navigation, scripts and hidden text", () => {
		const page = extractPage(
			`<html><head><title>T</title><link rel="canonical" href="/x"></head><body><nav><a href="/a">Menu</a></nav><main><h1>Hi</h1><p>Visible &amp; real.</p><div hidden>secret</div><script>var x = "code";</script></main></body></html>`,
			"https://acme.test/x?utm_source=a",
		);
		expect(page.blocks).toEqual([
			{ kind: "heading", level: 1, text: "Hi" },
			{ kind: "text", text: "Visible & real." },
		]);
		expect(page.canonical).toBe("https://acme.test/x");
		expect(page.links).toEqual(["https://acme.test/a"]);
	});
});

describe("robots.txt", () => {
	it("uses our group over *, longest match wins, Allow wins ties", () => {
		const r = parseRobots(
			["User-agent: *", "Disallow: /", "", "User-agent: AeoKnowledgeBot", "Disallow: /private", "Allow: /private/ok$", "Disallow: /*.pdf$", "Crawl-delay: 3", "Sitemap: https://acme.test/s.xml"].join("\n"),
			"AeoKnowledgeBot",
		);
		expect(r.allowed("/")).toBe(true);
		expect(r.allowed("/private/x")).toBe(false);
		expect(r.allowed("/private/ok")).toBe(true);
		expect(r.allowed("/private/ok/more")).toBe(false);
		expect(r.allowed("/doc.pdf")).toBe(false);
		expect(r.crawlDelaySec).toBe(3);
		expect(r.sitemaps).toEqual(["https://acme.test/s.xml"]);
		expect(parseRobots("User-agent: *\nDisallow: /", "AeoKnowledgeBot").allowed("/a")).toBe(false);
		expect(parseRobots("User-agent: *\nDisallow:", "AeoKnowledgeBot").allowed("/a")).toBe(true);
	});
});

describe("secret scrub", () => {
	it("leaves ordinary product code readable", () => {
		const code = [
			'import { PlanCard } from "./components/pricing/PlanCard.tsx";',
			"const password = z.string().min(8);",
			'const label = t("settings.apiKeyLabel");',
			"export const useSubscriptionPlanFeatureFlags = () => flags.proPlanEnabled;",
			'const url = "https://bemeapp.ai/pricing";',
			'const token = await getToken();',
		].join("\n");
		const out = scrubSecrets(code);
		expect(out.redactions).toBe(0);
		expect(out.text).toBe(code);
	});

	it("never selects env files, keys, lockfiles, tests or dependencies", () => {
		for (const p of [".env", ".env.local", "config/.env.production", "certs/server.pem", "id_rsa", "pnpm-lock.yaml", "src/a.test.ts", "node_modules/x/README.md", "secrets.json", "logo.png"]) {
			expect(classifyFile(p), p).toBeNull();
		}
		for (const p of ["README.md", "package.json", "src/pages/Pricing.tsx", "src/locales/en.json", "src/routes.tsx", "supabase/functions/checkout/index.ts"]) {
			expect(classifyFile(p), p).not.toBeNull();
		}
	});
});
