/**
 * The AI-gap score and the rank. A transparent heuristic: no paid SEO data, no
 * model-made numbers except the 0-1 `fit`. The model reports what it saw in
 * the search results for the question (which results answer exactly this
 * question well, which are competitors, which are people asking it); this
 * file turns that into numbers, and every input and component is stored with
 * the candidate (`scoreBreakdown`).
 *
 * Formula ai-gap-v2 (v1 let every candidate with a competitor result and no
 * page of ours score 0.66-0.99, so the list barely separated):
 *
 * AI gap (0-1): how open the question's answer space is to us.
 *   aiGap = notCoveredByUs * (0.70 * answerOpenness + 0.30 * competitorPresence)
 *     answerOpenness     = 1 / (1 + strong exact-answer pages)   none 1, one 0.5, two 0.33, three 0.25
 *                          (a strong page about a broader topic does not close the gap)
 *     competitorPresence = min(1, distinct competitor domains in the results / 3)
 *     notCoveredByUs     = 0 if our domain ranks for it or we already have a similar post, else 1
 *
 * Rank (0-1, orders the weekly list):
 *   rank = 0.35 * aiGap + 0.20 * demand + 0.25 * productFit + 0.10 * specificity + 0.10 * factCoverage + boost
 *     demand       = 1 - e^(-askers / 2)                        one place 0.39, two 0.63, three 0.78, five 0.92
 *                    askers = distinct domains where people ask it: Reddit, forum and People Also Ask sources
 *                    and search results that are people asking it count 1; other sources (vendor FAQs,
 *                    search pages) count 0.5
 *     productFit   = 0.60 * fit + 0.40 * intentValue           intent: transactional 1, commercial 0.9,
 *                                                               informational 0.6, navigational 0.2
 *     specificity  = by topic words in the question: 1 → 0.2, 2 → 0.4, 3 → 0.6, 4 → 0.8, 5-9 → 1, 10+ → 0.8
 *     factCoverage = share of the question's topic words found in the site's product facts
 *                    (0.5 when there are no facts yet): can we answer it from what we know?
 *     boost        = 0.05 when competitors are cited and we are not (story 40), else 0
 *   clamped to 0-1.
 *
 * Volume and difficulty are not part of the score: they stay null.
 */
import type { GapResult, KeywordIntent, KeywordSource, ScoreBreakdown } from "@aeo/contracts";
import { contentTokens, hostOf } from "./text.ts";

export const FORMULA_VERSION = "ai-gap-v2";
export const AI_GAP_WEIGHTS = { answerOpenness: 0.7, competitorPresence: 0.3 } as const;
export const RANK_WEIGHTS = { aiGap: 0.35, demand: 0.2, productFit: 0.25, specificity: 0.1, factCoverage: 0.1 } as const;
export const PRODUCT_FIT_WEIGHTS = { fit: 0.6, intent: 0.4 } as const;
export const INTENT_VALUE: Record<KeywordIntent, number> = { transactional: 1, commercial: 0.9, informational: 0.6, navigational: 0.2 };
export const COMPETITOR_BOOST = 0.05;
/** Source kinds that are people asking the question (count 1 toward demand); the rest count 0.5. */
const ASKING_KINDS = new Set(["reddit", "forum", "paa"]);

const clamp01 = (n: number) => Math.min(1, Math.max(0, n));
const round = (n: number) => Math.round(n * 1000) / 1000;

export interface ScoreInput {
	question: string;
	intent: KeywordIntent;
	results: GapResult[];
	/** A post of ours already covers a very similar question. */
	similarPost: boolean;
	/** Where discovery found the question. */
	sources: Pick<KeywordSource, "url" | "kind">[];
	/** 0-1 from the model: how well the question fits the site's product and audience. */
	fit: number;
	/** 0-1, from factCoverage(). */
	factCoverage: number;
	note: string | null;
}

/** Share of the question's topic words that appear in the product facts; 0.5 when there are no facts. */
export function factCoverage(question: string, facts: readonly string[]): number {
	if (facts.length === 0) return 0.5;
	const q = contentTokens(question);
	if (q.size === 0) return 0;
	const known = contentTokens(facts.join(" "));
	let hit = 0;
	for (const t of q) if (known.has(t)) hit++;
	return hit / q.size;
}

export function specificityOf(question: string): number {
	const n = contentTokens(question).size;
	if (n <= 1) return 0.2;
	if (n <= 4) return n * 0.2;
	if (n <= 9) return 1;
	return 0.8;
}

/** Distinct domains where people ask the question, weighted (see the formula). */
function askersOf(input: ScoreInput): { askers: number; domains: string[] } {
	const weight = new Map<string, number>();
	const add = (domain: string | null, w: number) => {
		if (domain) weight.set(domain, Math.max(weight.get(domain) ?? 0, w));
	};
	for (const s of input.sources) add(hostOf(s.url), ASKING_KINDS.has(s.kind) ? 1 : 0.5);
	for (const r of input.results) if (r.asking && !r.own) add(r.domain, 1);
	return { askers: [...weight.values()].reduce((a, b) => a + b, 0), domains: [...weight.keys()] };
}

export function computeScore(input: ScoreInput): ScoreBreakdown {
	const { results } = input;
	const strong = results.filter((r) => r.strongAnswer).length;
	// A strong page about a broader topic does not close the gap; older results without `exact` count as exact.
	const strongExact = results.filter((r) => r.strongAnswer && r.exact !== false).length;
	// Distinct competitor domains: one competitor ranking twice is still one competitor.
	const competitors = new Set(results.filter((r) => r.competitor && !r.own).map((r) => r.domain)).size;
	const ownRanks = results.some((r) => r.own);

	const weakAnswers = results.length === 0 ? 0.5 : 1 - strong / results.length;
	const answerOpenness = 1 / (1 + strongExact);
	const competitorPresence = clamp01(competitors / 3);
	const siteHasPage = ownRanks || input.similarPost;
	const notCoveredByUs = siteHasPage ? 0 : 1;
	const aiGap = clamp01(notCoveredByUs * (AI_GAP_WEIGHTS.answerOpenness * answerOpenness + AI_GAP_WEIGHTS.competitorPresence * competitorPresence));

	const { askers, domains } = askersOf(input);
	const demand = clamp01(1 - Math.exp(-askers / 2));
	const fit = clamp01(input.fit);
	const intentValue = INTENT_VALUE[input.intent] ?? 0.5;
	const productFit = clamp01(PRODUCT_FIT_WEIGHTS.fit * fit + PRODUCT_FIT_WEIGHTS.intent * intentValue);
	const specificity = specificityOf(input.question);
	const coverage = clamp01(input.factCoverage);

	const competitorCited = competitors > 0;
	const boost = competitorCited && !siteHasPage ? COMPETITOR_BOOST : 0;
	const rank = clamp01(
		RANK_WEIGHTS.aiGap * aiGap +
			RANK_WEIGHTS.demand * demand +
			RANK_WEIGHTS.productFit * productFit +
			RANK_WEIGHTS.specificity * specificity +
			RANK_WEIGHTS.factCoverage * coverage +
			boost,
	);

	const sourceDomains = [...new Set(input.sources.flatMap((s) => hostOf(s.url) ?? []))];
	return {
		formula: FORMULA_VERSION,
		rank: round(rank),
		aiGap: round(aiGap),
		components: {
			weakAnswers: round(weakAnswers),
			competitorPresence: round(competitorPresence),
			notCoveredByUs,
			demand: round(demand),
			fit: round(fit),
			competitorsWeAreNotBoost: boost,
			answerOpenness: round(answerOpenness),
			productFit: round(productFit),
			specificity: round(specificity),
			factCoverage: round(coverage),
		},
		weights: {
			...Object.fromEntries(Object.entries(AI_GAP_WEIGHTS).map(([k, v]) => [`aiGap.${k}`, v])),
			...Object.fromEntries(Object.entries(RANK_WEIGHTS).map(([k, v]) => [`rank.${k}`, v])),
			...Object.fromEntries(Object.entries(PRODUCT_FIT_WEIGHTS).map(([k, v]) => [`productFit.${k}`, v])),
			"rank.competitorBoost": COMPETITOR_BOOST,
		},
		inputs: {
			results,
			competitorCited,
			siteHasPage,
			siteHasPageBecause: [...(ownRanks ? ["search result"] : []), ...(input.similarPost ? ["post"] : [])],
			sourceDomains,
			askers: round(askers),
			askingDomains: domains,
			strongExactAnswers: strongExact,
			intent: input.intent,
			intentValue,
		},
		note: input.note,
	};
}
