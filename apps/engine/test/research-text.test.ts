import { describe, expect, it } from "vitest";
import { computeScore } from "../src/research/score.ts";
import { forbiddenTopicIn, isNearDuplicate, isOwnHost, normalizeQuestion } from "../src/research/text.ts";

describe("question matching", () => {
	it("treats punctuation, case and word endings as the same question", () => {
		expect(normalizeQuestion("  What's the BEST CRM, for startups?? ")).toBe("what s the best crm for startups");
		expect(isNearDuplicate("How do I track habits?", "how to track habit")).toBe(true);
		expect(isNearDuplicate("best habit tracker apps", "best habit tracker apps for iphone")).toBe(true);
	});

	it("keeps different questions apart", () => {
		expect(isNearDuplicate("How do I build a daily routine?", "How do I track my spending?")).toBe(false);
		expect(isNearDuplicate("What is a habit loop?", "What is a habit tracker?")).toBe(false);
	});

	it("finds a forbidden topic by phrase or by all of its words", () => {
		expect(forbiddenTopicIn("Is online gambling legal?", ["online gambling"])).toBe("online gambling");
		expect(forbiddenTopicIn("Can I get advice on medical issues?", ["medical advice"])).toBe("medical advice");
		expect(forbiddenTopicIn("Gambling with habits", ["gambling"])).toBe("gambling");
		expect(forbiddenTopicIn("How to build habits", ["online gambling", "medical advice"])).toBeNull();
	});

	it("matches the site's own domain and its subdomains only", () => {
		expect(isOwnHost("bemeapp.ai", "bemeapp.ai")).toBe(true);
		expect(isOwnHost("blog.bemeapp.ai", "bemeapp.ai")).toBe(true);
		expect(isOwnHost("notbemeapp.ai", "bemeapp.ai")).toBe(false);
	});
});

describe("AI-gap score (ai-gap-v2)", () => {
	let n = 0;
	const r = (strongAnswer: boolean, competitor: boolean, own = false, domain = `d${n++}.example.com`, extra: { exact?: boolean; asking?: boolean } = {}) => ({ url: `https://${domain}/a${n}`, domain, strongAnswer, competitor, own, ...extra });
	const src = (...hosts: string[]) => hosts.map((h) => ({ url: `https://${h}/q`, kind: "reddit" as const }));
	const base = { question: "How do I price a photo bundle for my fans?", intent: "commercial" as const, factCoverage: 1, note: null };

	it("is highest when no page answers exactly, competitors are cited and we have no page", () => {
		const open = computeScore({ ...base, results: [r(false, true), r(false, true), r(false, true)], similarPost: false, sources: src("a.com", "b.com", "c.com", "d.com", "e.com"), fit: 1 });
		const closed = computeScore({ ...base, results: [r(true, false), r(true, false), r(true, false, true)], similarPost: true, sources: src("a.com"), fit: 1 });
		expect(open.aiGap).toBe(1);
		expect(open.components.competitorsWeAreNotBoost).toBeGreaterThan(0);
		expect(open.rank).toBeGreaterThan(0.95);
		expect(closed.aiGap).toBe(0);
		expect(closed.rank).toBeLessThan(0.6);
	});

	it("stores its inputs and weights so the operator can see why", () => {
		const s = computeScore({ ...base, results: [r(true, true)], similarPost: true, sources: src("a.com", "a.com"), fit: 0.5, note: "n" });
		expect(s.inputs).toMatchObject({ competitorCited: true, siteHasPage: true, siteHasPageBecause: ["post"], sourceDomains: ["a.com"], askers: 1, intent: "commercial" });
		expect(s.weights).toMatchObject({ "aiGap.answerOpenness": 0.7, "rank.aiGap": 0.35 });
		expect(s.note).toBe("n");
	});

	it("counts a competitor once however many of its pages rank", () => {
		const twice = computeScore({ ...base, results: [r(false, true, false, "same.example.com"), r(false, true, false, "same.example.com")], similarPost: false, sources: [], fit: 1 });
		expect(twice.components.competitorPresence).toBe(0.333);
	});

	it("a strong page on a broader topic does not close the gap; an exact one does", () => {
		const broad = computeScore({ ...base, results: [r(true, false, false, undefined, { exact: false })], similarPost: false, sources: [], fit: 1 });
		const exact = computeScore({ ...base, results: [r(true, false, false, undefined, { exact: true })], similarPost: false, sources: [], fit: 1 });
		expect(broad.components.answerOpenness).toBe(1);
		expect(exact.components.answerOpenness).toBe(0.5);
		expect(exact.rank).toBeLessThan(broad.rank);
	});

	it("more places asking means more demand, with diminishing returns", () => {
		const d = (k: number) => computeScore({ ...base, results: [], similarPost: false, sources: src(...Array.from({ length: k }, (_, i) => `f${i}.example.org`)), fit: 1 }).components.demand;
		expect(d(1)).toBeLessThan(d(2));
		expect(d(2)).toBeLessThan(d(4));
		expect(d(4) - d(2)).toBeLessThan(d(2) - d(0));
	});

	it("is neutral about answer quality when nothing was found", () => {
		expect(computeScore({ ...base, results: [], similarPost: false, sources: [], fit: 0.5 }).components.weakAnswers).toBe(0.5);
	});
});
