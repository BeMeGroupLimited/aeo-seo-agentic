/**
 * The review rubric: one definition shared by the writer, the reviser and the
 * reviewer, so what the writer aims at and what the review gate scores cannot
 * drift apart. The threshold (`reviewMinScore`) stays site-profile data.
 *
 * Each criterion has a stable id (the reviewer reports scores under it), what
 * the reviewer checks, and what the writer must do to earn the score.
 */

export interface RubricCriterion {
	id: string;
	name: string;
	/** What the reviewer scores (0-10). */
	check: string;
	/** What the writer does to earn the score. */
	write: string;
}

export const REVIEW_RUBRIC: readonly RubricCriterion[] = [
	{
		id: "direct-answer",
		name: "Direct answer",
		check:
			"The answer block replies to the query in its first sentence, completely and specifically, in the allowed word range. A reader who reads only the answer is satisfied. Hedging (\"It depends\"), scene-setting or a restated question in the first sentence scores 6 or less. A sentence in the answer that does not serve the reply (product positioning, channel or feature description the query did not ask about) costs points.",
		write:
			"Open the answer with the reply itself and commit (\"Yes, if ...\", \"No, unless ...\", \"An AI twin is ...\", \"Use X when ...\"); never \"It depends\". Name the concrete thing the reader asked about. Every sentence of the answer serves the reply: its main condition, limit or next step. Keep it within the word range; count the words.",
	},
	{
		id: "accuracy",
		name: "Accurate and specific",
		check:
			"Every statement is specific and supported by the knowledge given; no hype, no invented numbers, features, prices or quotes. Claims about competitors or other products are only what is publicly known and fair, or absent. Any invented or unsupported figure scores 5 or less.",
		write:
			"State only what the knowledge chunks say about the product, company and market. Prefer fewer, well-supported claims over many thin ones. Never write a number (price, percentage, count, duration) that is not in a chunk. Say plainly what the product does not do or does not do yet when the reader would want to know. Never describe a competitor's features or prices: name the category or the criteria instead.",
	},
	{
		id: "structure",
		name: "Structure",
		check:
			"Clear, distinct headings in a logical order; scannable; nothing repeated (no second \"short answer\" or summary section that restates the answer, no fact restated in several sections); the FAQ asks questions the headings do not already cover.",
		write:
			"Each section heading names one sub-question the reader has, in the order they would ask it. Never repeat the answer as a section. Write each fact once. FAQ questions must be new questions a reader would still have, not rephrased section headings.",
	},
	{
		id: "usefulness",
		name: "Useful to the reader",
		check:
			"It fully satisfies someone who asked the query: covers the obvious follow-up questions, gives practical detail (steps, criteria, examples, limits), and is honest about trade-offs. A thin or one-sided post scores 6 or less.",
		write:
			"Answer the follow-up questions the reader will have next about this query (how it works, limits, what to watch out for, what to do next); leave out product facts that do not serve the question. Give concrete steps, criteria or examples, including practical general guidance the reader can act on. For \"best\" and \"compare\" posts, give the reader fair selection criteria that apply to any option, and be honest about where the product fits and where it does not.",
	},
	{
		id: "tone",
		name: "Tone and call to action",
		check:
			"Clear, plain English, on brand, not salesy; no filler (\"In this article\", \"In today's world\", \"Let's dive in\"); no em dashes; the call to action fits the reader's question.",
		write:
			"Plain, friendly, direct sentences. No filler openers or closers, no \"In this article\", no exclamation marks, no em dashes (use commas, colons or full stops). Mention the product where it genuinely helps the reader; pick the call to action that matches the question.",
	},
] as const;

export const RUBRIC_IDS = REVIEW_RUBRIC.map((c) => c.id);

/** The rubric as the reviewer reads it. */
export function rubricForReviewer(): string {
	return REVIEW_RUBRIC.map((c, i) => `${i + 1}. ${c.id} (${c.name}): ${c.check}`).join("\n");
}

/** The same rubric as the writer and reviser read it: what the editor checks and how to earn it. */
export function rubricForWriter(minScore: number): string {
	return [
		`A strict editor will score the post from 0 to 10 on each criterion below and overall; it publishes only at ${minScore}/10 or more. Write to earn that score:`,
		...REVIEW_RUBRIC.map((c, i) => `${i + 1}. ${c.name}. The editor checks: ${c.check} How to earn it: ${c.write}`),
	].join("\n");
}
