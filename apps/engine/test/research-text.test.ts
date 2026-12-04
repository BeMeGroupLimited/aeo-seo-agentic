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

describe("AI-gap score", () => {
	let n = 0;
	const r = (strongAnswer: boolean, competitor: boolean, own = false, domain = `d${n++}.example.com`) => ({ url: `https://${domain}/a${n}`, domain, strongAnswer, competitor, own });

	it("is highest when top results are weak, competitors are cited and we have no page", () => {
		const open = computeScore({ results: [r(false, true), r(false, true)], similarPost: false, sourceDomains: ["a.com", "b.com", "c.com"], fit: 1, note: null });
		const closed = computeScore({ results: [r(true, false), r(true, false), r(true, false, true)], similarPost: true, sourceDomains: ["a.com"], fit: 1, note: null });
		expect(open.aiGap).toBe(1);
		expect(open.components.competitorsWeAreNotBoost).toBeGreaterThan(0);
		expect(open.rank).toBe(1);
		expect(closed.aiGap).toBe(0);
		expect(closed.rank).toBeLessThan(0.4);
	});

	it("stores its inputs and weights so the operator can see why", () => {
		const s = computeScore({ results: [r(true, true)], similarPost: true, sourceDomains: ["a.com", "a.com"], fit: 0.5, note: "n" });
		expect(s.inputs).toMatchObject({ competitorCited: true, siteHasPage: true, siteHasPageBecause: ["post"], sourceDomains: ["a.com"] });
		expect(s.weights).toMatchObject({ weakAnswers: 0.3, competitorPresence: 0.3, notCoveredByUs: 0.4 });
		expect(s.note).toBe("n");
	});

	it("counts a competitor once however many of its pages rank", () => {
		const twice = computeScore({ results: [r(false, true, false, "same.example.com"), r(false, true, false, "same.example.com")], similarPost: false, sourceDomains: [], fit: 1, note: null });
		expect(twice.components.competitorPresence).toBe(0.5);
	});

	it("is neutral about answer quality when nothing was found", () => {
		expect(computeScore({ results: [], similarPost: false, sourceDomains: [], fit: 0.5, note: null }).components.weakAnswers).toBe(0.5);
	});
});
