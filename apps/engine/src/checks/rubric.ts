/**
 * The review rubric: one definition shared by the writer, the reviser and the
 * reviewer, so what the writer aims at and what the review gate scores cannot
 * drift apart. The threshold (`reviewMinScore`) stays site-profile data.
 *
 * Each criterion has a stable id (the reviewer reports scores under it), what
 * the reviewer checks, what the writer must do to earn the score, and anchors:
 * what a 6, 7, 8 and 9 look like, so two reviews of the same post land on the
 * same score. The calibration examples come from an unrelated niche (home
 * coffee) so the anchors do not overfit any client.
 */

export interface RubricCriterion {
	id: string;
	name: string;
	/** What the reviewer scores (0-10). */
	check: string;
	/** What the writer does to earn the score. */
	write: string;
	/** What a post at each score band looks like on this criterion. */
	bands: { 6: string; 7: string; 8: string; 9: string };
}

export const REVIEW_RUBRIC: readonly RubricCriterion[] = [
	{
		id: "direct-answer",
		name: "Direct answer",
		check:
			"The answer block replies to the query in its first sentence, completely and specifically, in the allowed word range. A reader who reads only the answer is satisfied. Hedging (\"It depends\"), scene-setting or a restated question in the first sentence scores 6 or less. A sentence in the answer that does not serve the reply (product positioning, channel or feature description the query did not ask about) costs points.",
		write:
			"Open the answer with the reply itself and commit (\"Yes, if ...\", \"No, unless ...\", \"An AI twin is ...\", \"Use X when ...\"); never \"It depends\". Name the concrete thing the reader asked about. Every sentence of the answer serves the reply: its main condition, limit or next step. Keep it within the word range; count the words.",
		bands: {
			6: "the first sentence hedges, sets the scene or restates the question; the reply comes later or stays vague",
			7: "the first sentence replies, but loosely (no concrete subject or condition), or one answer sentence is off the question",
			8: "the first sentence is a committed, specific reply; the rest gives its main condition or limit; nothing off the question",
			9: "as 8, and a reader could act on the answer alone: the reply, the deciding condition and the next step, in plain words",
		},
	},
	{
		id: "accuracy",
		name: "Accurate and specific",
		check:
			"Every statement is specific and supported by the knowledge given; no hype, no invented numbers, features, prices or quotes. Claims about competitors or other products are only what is publicly known and fair, or absent. Any statement of fact the knowledge does not support, even one that goes only slightly beyond it (a stronger promise, an extra detail, a wider claim), is a factual risk and scores 5 or less; it is never a minor issue.",
		write:
			"State only what the knowledge chunks say about the product, company and market. Prefer fewer, well-supported claims over many thin ones. Never write a number (price, percentage, count, duration) that is not in a chunk. Say plainly what the product does not do or does not do yet when the reader would want to know. Never describe a competitor's features or prices: name the category or the criteria instead.",
		bands: {
			6: "everything is supported, but general claims are vague hype or the post leans on generic statements throughout",
			7: "everything is supported, but some statements are generic where the chunks allow a specific one, or one phrase overstates",
			8: "every product statement is supported and specific; general guidance is plainly labelled as general; no hype",
			9: "as 8, and the post states the product's limits where the reader would want them",
		},
	},
	{
		id: "structure",
		name: "Structure",
		check:
			"Clear, distinct headings in a logical order; scannable; nothing repeated (no second \"short answer\" or summary section that restates the answer, no fact restated in several sections); the FAQ asks questions the headings do not already cover.",
		write:
			"Each section heading names one sub-question the reader has, in the order they would ask it. Never repeat the answer as a section. Write each fact once. FAQ questions must be new questions a reader would still have, not rephrased section headings.",
		bands: {
			6: "a section or FAQ item repeats the answer or another section, or headings are vague labels (\"Overview\", \"Conclusion\")",
			7: "headings are distinct, but one fact appears twice or one FAQ question rephrases a heading",
			8: "each heading is one distinct sub-question in reading order; each fact appears once; FAQ adds new questions",
			9: "as 8, and the order follows the reader's next question so closely that skimming the headings answers the query",
		},
	},
	{
		id: "usefulness",
		name: "Useful to the reader",
		check:
			"It fully satisfies someone who asked the query: covers the obvious follow-up questions, gives practical detail (steps, criteria, examples, limits), and is honest about trade-offs. A thin or one-sided post scores 6 or less.",
		write:
			"Answer the follow-up questions the reader will have next about this query (how it works, limits, what to watch out for, what to do next); leave out product facts that do not serve the question. Give concrete steps, criteria or examples, including practical general guidance the reader can act on. For \"best\" and \"compare\" posts, give the reader fair selection criteria that apply to any option, and be honest about where the product fits and where it does not.",
		bands: {
			6: "thin or one-sided: an obvious follow-up question is missing, or the post is mostly product description",
			7: "covers the main follow-ups, but one is shallow (no step, criterion or example) or a trade-off is glossed over",
			8: "covers the obvious follow-ups with concrete steps, criteria or examples, and states the trade-offs fairly",
			9: "as 8, and adds one practical insight a knowledgeable person would give (a common mistake, a test, a threshold from the chunks)",
		},
	},
	{
		id: "tone",
		name: "Tone and call to action",
		check:
			"Clear, plain English, on brand, not salesy; no filler (\"In this article\", \"In today's world\", \"Let's dive in\"); no em dashes; the call to action fits the reader's question.",
		write:
			"Plain, friendly, direct sentences. No filler openers or closers, no \"In this article\", no exclamation marks, no em dashes (use commas, colons or full stops). Mention the product where it genuinely helps the reader; pick the call to action that matches the question.",
		bands: {
			6: "salesy or padded: filler openers, repeated pitches, or a call to action unrelated to the question",
			7: "plain overall, but one salesy line, one filler sentence or a call to action that only loosely fits",
			8: "plain and direct throughout; the product appears where it helps; the call to action matches the question",
			9: "as 8, and reads like a knowledgeable friend: short sentences, concrete words, no pitch at all outside the call to action",
		},
	},
] as const;

export const RUBRIC_IDS = REVIEW_RUBRIC.map((c) => c.id);

/**
 * What counts as unsupported, for the reviewer (first review and re-review).
 * The gate enforces it: any listed statement holds the post (checks/gates.ts).
 */
export const UNSUPPORTED_RULE =
	"A statement is unsupported when it states a fact about the product, the company, a competitor, the market or a number that no knowledge chunk given supports, including one that goes only slightly beyond a chunk (a stronger promise, an extra detail, a wider claim). Plainly general advice is not a statement of fact. An unsupported statement is a factual risk, never minor: it scores accuracy 5 or less.";

/**
 * Short scored examples from an unrelated niche (a home-coffee site), so the
 * reviewer anchors its bands the same way on every client.
 */
export const CALIBRATION_EXAMPLES: readonly string[] = [
	'Query "How long does ground coffee stay fresh?". Answer: "Coffee is a complex product, and freshness depends on many factors. Many people wonder how long it lasts." Scores: direct-answer 5 (no reply in the first sentence; scene-setting). Fix: open with the reply, e.g. "Ground coffee tastes fresh for about one to two weeks in an airtight container" (only when the knowledge states that figure; otherwise give the storage condition without a number).',
	'Query "Is a burr grinder worth it for pour-over?". Answer opens "Yes, if you brew pour-over daily: a burr grinder gives an even grind, which makes the cup less bitter." Sections: why grind size matters, burr vs blade, what to look for, when a blade grinder is enough. One section repeats the "even grind" fact; FAQ asks "Do I need a burr grinder?" (a rephrased heading). Scores: direct-answer 8, accuracy 8, structure 7, usefulness 8, tone 8; overall 7.8. Fixes: remove the repeated even-grind sentence from "What to look for"; replace the FAQ question with a new one, e.g. "How often should I clean a burr grinder?". With both done, it is an 8.',
	'Query "Best espresso machine for beginners". The post gives fair criteria (budget, steam wand, warm-up time, cleaning), says where the shop\'s own machine fits and where a cheaper one is enough, cites only stated specs, and the call to action is the shop\'s buying guide. Scores: all criteria 8 or 9; overall 8.6. A reviewer who would still ask for more examples here is moving the goalposts: an 8 is "ready to publish as is", not "perfect".',
];

const bandText = (c: RubricCriterion) => `   Anchors: 6 = ${c.bands[6]}; 7 = ${c.bands[7]}; 8 = ${c.bands[8]}; 9 = ${c.bands[9]}.`;

/** The rubric as the reviewer reads it, with the score anchors and calibration examples. */
export function rubricForReviewer(): string {
	return [
		...REVIEW_RUBRIC.flatMap((c, i) => [`${i + 1}. ${c.id} (${c.name}): ${c.check}`, bandText(c)]),
		"Score each criterion by the anchor it matches; use the half-points between them only when a post is clearly between two anchors. The overall score is the mean of the criteria unless one criterion is 5 or less (then the overall is at most 6).",
		"Calibration examples from an unrelated site (for the scale only, not for content):",
		...CALIBRATION_EXAMPLES.map((e) => `- ${e}`),
	].join("\n");
}

/** The same rubric as the writer and reviser read it: what the editor checks, how to earn it, and what an 8 looks like. */
export function rubricForWriter(minScore: number): string {
	return [
		`A strict editor will score the post from 0 to 10 on each criterion below and overall; it publishes only at ${minScore}/10 or more. Write to earn that score:`,
		...REVIEW_RUBRIC.map((c, i) => `${i + 1}. ${c.name}. The editor checks: ${c.check} How to earn it: ${c.write} An 8 looks like: ${c.bands[8]}. A 9: ${c.bands[9]}.`),
	].join("\n");
}
