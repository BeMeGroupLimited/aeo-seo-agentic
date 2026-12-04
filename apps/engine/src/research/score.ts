/**
 * The AI-gap score and the rank. A transparent heuristic: no paid SEO data, no
 * model-made numbers except the 0-1 `fit`. The model reports what it saw in
 * the search results for the question (which results answer it directly,
 * which are competitors); this file turns that into numbers, and every input
 * and component is stored with the candidate (`scoreBreakdown`).
 *
 * AI gap (0-1): how open the question's answer space is to us.
 *   aiGap = 0.30 * weakAnswers + 0.30 * competitorPresence + 0.40 * notCoveredByUs
 *     weakAnswers        = 1 - strong answer pages / results considered (0.5 when nothing was found)
 *     competitorPresence = min(1, distinct competitor domains in the results / 2)
 *     notCoveredByUs     = 0 if our domain ranks for it or we already have a similar post, else 1
 *
 * Rank (0-1, orders the weekly list):
 *   rank = 0.60 * aiGap + 0.20 * demand + 0.20 * fit + boost
 *     demand = min(1, distinct source domains the question was found on / 3)
 *     boost  = 0.15 when competitors are cited and we are not (story 40), else 0
 *   clamped to 0-1.
 *
 * Volume and difficulty are not part of the score: they stay null.
 */
import type { GapResult, ScoreBreakdown } from "@aeo/contracts";

export const FORMULA_VERSION = "ai-gap-v1";
export const AI_GAP_WEIGHTS = { weakAnswers: 0.3, competitorPresence: 0.3, notCoveredByUs: 0.4 } as const;
export const RANK_WEIGHTS = { aiGap: 0.6, demand: 0.2, fit: 0.2 } as const;
export const COMPETITOR_BOOST = 0.15;

const clamp01 = (n: number) => Math.min(1, Math.max(0, n));
const round = (n: number) => Math.round(n * 1000) / 1000;

export interface ScoreInput {
	results: GapResult[];
	/** A post of ours already covers a very similar question. */
	similarPost: boolean;
	sourceDomains: string[];
	/** 0-1 from the model: how well the question fits the site's product and audience. */
	fit: number;
	note: string | null;
}

export function computeScore(input: ScoreInput): ScoreBreakdown {
	const { results } = input;
	const strong = results.filter((r) => r.strongAnswer).length;
	// Distinct competitor domains: one competitor ranking twice is still one competitor.
	const competitors = new Set(results.filter((r) => r.competitor && !r.own).map((r) => r.domain)).size;
	const ownRanks = results.some((r) => r.own);

	const weakAnswers = results.length === 0 ? 0.5 : 1 - strong / results.length;
	const competitorPresence = clamp01(competitors / 2);
	const siteHasPage = ownRanks || input.similarPost;
	const notCoveredByUs = siteHasPage ? 0 : 1;
	const demand = clamp01(new Set(input.sourceDomains).size / 3);
	const fit = clamp01(input.fit);

	const aiGap = clamp01(
		AI_GAP_WEIGHTS.weakAnswers * weakAnswers + AI_GAP_WEIGHTS.competitorPresence * competitorPresence + AI_GAP_WEIGHTS.notCoveredByUs * notCoveredByUs,
	);
	const competitorCited = competitors > 0;
	const boost = competitorCited && !siteHasPage ? COMPETITOR_BOOST : 0;
	const rank = clamp01(RANK_WEIGHTS.aiGap * aiGap + RANK_WEIGHTS.demand * demand + RANK_WEIGHTS.fit * fit + boost);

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
		},
		weights: { ...AI_GAP_WEIGHTS, ...Object.fromEntries(Object.entries(RANK_WEIGHTS).map(([k, v]) => [`rank.${k}`, v])), "rank.competitorBoost": COMPETITOR_BOOST },
		inputs: {
			results,
			competitorCited,
			siteHasPage,
			siteHasPageBecause: [...(ownRanks ? ["search result"] : []), ...(input.similarPost ? ["post"] : [])],
			sourceDomains: [...new Set(input.sourceDomains)],
		},
		note: input.note,
	};
}
