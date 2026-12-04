/**
 * Research module: weekly ranked keyword candidates for a site (spec stories
 * 22, 23, 27, 40). No paid SEO data: volume and difficulty stay null.
 *
 * Job `research` (Monday, DEFAULT_SCHEDULES.research):
 *   1. read the profile, product facts, existing posts and every existing keyword (rejected ones too);
 *   2. discover real questions with the model's server-side web search (People Also Ask, Reddit and
 *      forum threads, competitor FAQs), keeping the source URLs;
 *   3. drop forbidden topics, rejected and duplicate questions (normalised text plus token overlap), merge
 *      duplicates found in the same batch;
 *   4. check each survivor against the web (strong exact-answer pages? competitors cited? people asking it?
 *      do we have a page?) and score it with the transparent formula in score.ts (ai-gap-v2: AI gap, demand
 *      across distinct asking places, product fit with intent, specificity, coverage by our product facts);
 *   5. check the proposed template against the site's knowledge (fit.ts): `stats` needs ≥3 relevant figures,
 *      `compare`/`best` need evidence about the compared things; otherwise `answer`, with why in the breakdown;
 *   6. store the top 15-25 as `new` keywords with their score breakdown, then tell Slack if the site has a
 *      `slack-webhook` secret.
 * Public interface: `jobs`, `createResearchJob({ loadContext })`, `ResearchContext`, `computeScore`.
 */
import { KeywordSourceSchema, KEYWORD_INTENTS, KEYWORD_TEMPLATES, type GapResult, type KeywordIntent, type KeywordSource, type KeywordTemplate, type ResearchRunOutput } from "@aeo/contracts";
import { z } from "zod";
import { describeNotify, notifyBatchReady } from "../approval/notify.ts";
import { EngineError } from "../errors.ts";
import { DEFAULT_SCHEDULES } from "../jobs/schedules.ts";
import { defineJob, type JobContext } from "../jobs/types.ts";
import { retrieve } from "../knowledge/index.ts";
import { loadResearchContext, type ResearchContext } from "./context.ts";
import { commonTokens, FIT_K, templateFit, type Retrieve } from "./fit.ts";
import { discoverPrompt, gapPrompt, SYSTEM, webSearchTool } from "./prompts.ts";
import { computeScore, factCoverage } from "./score.ts";
import { DiscoveryOutputSchema, GapOutputSchema } from "./schemas.ts";
import { cleanText, forbiddenTopicIn, hostOf, isNearDuplicate, isOwnHost, similarity } from "./text.ts";

export { loadResearchContext, type ResearchContext } from "./context.ts";
export { comparedSides, figuresIn, isRelevant, templateFit } from "./fit.ts";
export { AI_GAP_WEIGHTS, COMPETITOR_BOOST, computeScore, factCoverage, FORMULA_VERSION, INTENT_VALUE, RANK_WEIGHTS } from "./score.ts";
export * from "./text.ts";

export const ResearchInputSchema = z.object({
	/** At most this many candidates are stored (spec: 15-25). */
	maxCandidates: z.int().min(1).max(25).default(25),
	/** Below this many, research asks the model once more for further questions. */
	minCandidates: z.int().min(1).max(25).default(15),
	/** How many questions to ask the model to find per discovery call. */
	discoverCount: z.int().min(5).max(60).default(32),
	/** Questions checked against the web per call. */
	gapBatchSize: z.int().min(1).max(10).default(5),
	/** At most this many survivors are checked against the web (cost cap). */
	maxGapPool: z.int().min(5).max(60).default(30),
});

/** A question that is below this fit (0-1) does not belong to the product and is dropped. */
const MIN_FIT = 0.35;
/** An existing post this close to a question (but not a duplicate) counts as "we already have a page". */
const SIMILAR_POST = 0.45;
const MAX_SOURCES = 3;
const MAX_RESULTS = 8;

interface Candidate {
	question: string;
	intent: KeywordIntent;
	template: KeywordTemplate;
	fit: number;
	sources: KeywordSource[];
}

interface Counters {
	discovered: number;
	duplicates: number;
	rejectedBefore: number;
	forbidden: number;
	unfit: number;
}

type Ctx = JobContext<z.infer<typeof ResearchInputSchema>>;

const clamp01 = (n: number) => (Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : 0);

/** Validate one model-made question; null when it is unusable. Everything from the web is cleaned here. */
function toCandidate(raw: z.infer<typeof DiscoveryOutputSchema>["questions"][number]): Candidate | null {
	const question = cleanText(raw.question, 200);
	if (question.length < 8 || question.split(" ").length < 2) return null;
	if (!KEYWORD_INTENTS.includes(raw.intent) || !KEYWORD_TEMPLATES.includes(raw.template)) return null;
	const sources: KeywordSource[] = [];
	for (const s of raw.sources) {
		const parsed = KeywordSourceSchema.safeParse({ url: s.url.trim(), title: cleanText(s.title ?? "", 300) || null, kind: s.kind });
		if (parsed.success && !sources.some((x) => x.url === parsed.data.url)) sources.push(parsed.data);
	}
	return { question, intent: raw.intent, template: raw.template, fit: clamp01(raw.fit), sources: sources.slice(0, MAX_SOURCES) };
}

const sourceDomains = (c: Candidate) => [...new Set(c.sources.flatMap((s) => hostOf(s.url) ?? []))];

function mergeInto(into: Candidate, other: Candidate): void {
	for (const s of other.sources) if (!into.sources.some((x) => x.url === s.url)) into.sources.push(s);
	into.sources = into.sources.slice(0, MAX_SOURCES * 2);
	into.fit = Math.max(into.fit, other.fit);
}

function toGapResults(site: { domain: string }, raw: z.infer<typeof GapOutputSchema>["assessments"][number] | undefined): GapResult[] {
	const out: GapResult[] = [];
	for (const r of raw?.results ?? []) {
		const url = r.url.trim().slice(0, 2000);
		const domain = hostOf(url);
		if (!domain || out.some((x) => x.url === url)) continue;
		const own = isOwnHost(domain, site.domain);
		out.push({ url, domain, strongAnswer: r.strongAnswer, exact: r.exact, competitor: r.competitor && !own, own, asking: r.asking && !own });
		if (out.length >= MAX_RESULTS) break;
	}
	return out;
}

export function createResearchJob(opts: { loadContext?: (db: Ctx["db"]) => Promise<ResearchContext> } = {}) {
	const loadContext = opts.loadContext ?? loadResearchContext;

	return defineJob({
		name: "research",
		description: "Find real questions people ask in the site's category, score the AI gap and propose 15-25 ranked keyword candidates.",
		input: ResearchInputSchema,
		schedule: DEFAULT_SCHEDULES.research,
		async handler(ctx: Ctx): Promise<ResearchRunOutput> {
			const { site, input } = ctx;
			const profile = site.profile;
			const ctxInfo = await loadContext(ctx.db);

			const existing = await ctx.db.keywords.allQuestions();
			const posts = await ctx.db.posts.list({ limit: 200 });
			const postTitles = posts.flatMap((p) => (p.title ? [p.title] : []));
			const known = [...existing.map((k) => ({ text: k.question, rejected: k.status === "rejected" })), ...postTitles.map((t) => ({ text: t, rejected: false }))];

			const counters: Counters = { discovered: 0, duplicates: 0, rejectedBefore: 0, forbidden: 0, unfit: 0 };
			const pool: Candidate[] = [];
			const scored = new Map<Candidate, { breakdown: ReturnType<typeof computeScore> }>();
			const unassessed = new Set<Candidate>();

			function accept(c: Candidate): void {
				counters.discovered++;
				if (forbiddenTopicIn(c.question, profile.forbiddenTopics)) return void counters.forbidden++;
				// Rejected questions are matched first so they are counted (and remembered) as rejected.
				const hit = known.find((k) => k.rejected && isNearDuplicate(c.question, k.text)) ?? known.find((k) => isNearDuplicate(c.question, k.text));
				if (hit) return void (hit.rejected ? counters.rejectedBefore++ : counters.duplicates++);
				const twin = pool.find((p) => isNearDuplicate(c.question, p.question));
				if (twin) {
					mergeInto(twin, c);
					return void counters.duplicates++;
				}
				if (c.fit < MIN_FIT) return void counters.unfit++;
				pool.push(c);
			}

			async function discover(want: number): Promise<void> {
				const res = await ctx.model.call({
					agent: "researcher",
					system: SYSTEM,
					messages: [{ role: "user", content: discoverPrompt(site, ctxInfo, { want, alreadyHave: [...known.map((k) => k.text), ...pool.map((p) => p.question)].slice(0, 150) }) }],
					schema: DiscoveryOutputSchema,
					tools: [webSearchTool(Math.max(8, Math.ceil(want / 3)))],
					maxTokens: 16_000,
				});
				for (const raw of res.output.questions) {
					const c = toCandidate(raw);
					if (c) accept(c);
					else counters.discovered++;
				}
			}

			async function assess(): Promise<void> {
				// Cheapest first: only questions we have not scored yet, best fit and demand first, capped.
				const todo = pool
					.filter((c) => !scored.has(c) && !unassessed.has(c))
					.sort((a, b) => b.fit * (1 + sourceDomains(b).length) - a.fit * (1 + sourceDomains(a).length))
					.slice(0, Math.max(0, input.maxGapPool - scored.size - unassessed.size));
				for (let i = 0; i < todo.length; i += input.gapBatchSize) {
					const batch = todo.slice(i, i + input.gapBatchSize);
					const numbered = batch.map((c, n) => ({ id: n + 1, question: c.question }));
					let assessments: z.infer<typeof GapOutputSchema>["assessments"] = [];
					try {
						const res = await ctx.model.call({
							agent: "researcher",
							system: SYSTEM,
							messages: [{ role: "user", content: gapPrompt(site, numbered) }],
							schema: GapOutputSchema,
							tools: [webSearchTool(batch.length + 2)],
							maxTokens: 8000,
						});
						assessments = res.output.assessments;
					} catch (e) {
						// A batch the model could not answer in the schema is scored without web evidence (visible in its breakdown).
						if (!(e instanceof EngineError) || e.code !== "model_output_invalid") throw e;
						ctx.log("gap check skipped for a batch", { reason: e.message });
					}
					batch.forEach((c, n) => {
						const a = assessments.find((x) => x.id === n + 1);
						if (!a) unassessed.add(c);
						const similarPost = postTitles.some((t) => similarity(c.question, t) >= SIMILAR_POST);
						const note = a ? cleanText(a.note, 500) || null : "not checked against the web";
						scored.set(c, {
							breakdown: computeScore({
								question: c.question,
								intent: c.intent,
								results: toGapResults(profile, a),
								similarPost,
								sources: c.sources,
								fit: c.fit,
								factCoverage: factCoverage(c.question, ctxInfo.productFacts),
								note,
							}),
						});
					});
				}
			}

			await discover(input.discoverCount);
			await assess();
			if (scored.size < input.minCandidates) {
				// One top-up round when too few survived filtering.
				await discover(Math.max(10, input.minCandidates + 5 - scored.size));
				await assess();
			}

			const ranked = [...scored.entries()].sort(([, a], [, b]) => b.breakdown.rank - a.breakdown.rank || b.breakdown.aiGap - a.breakdown.aiGap).slice(0, input.maxCandidates);

			// Template fit: a stats/compare/best post only when the knowledge can support it.
			const fromKnowledge: Retrieve = async (q) => (await retrieve(ctx.db, q, { k: FIT_K, evidenceOnly: true })).map((c) => ({ id: c.id, text: c.text }));
			const fromFacts: Retrieve = async () => ctxInfo.productFacts.map((text, i) => ({ id: `fact-${i}`, text }));
			const common = commonTokens(ctxInfo.productFacts);
			for (const [c, s] of ranked) {
				let fit;
				try {
					fit = await templateFit(c.question, c.template, fromKnowledge, { common });
				} catch (e) {
					ctx.log("template fit: knowledge retrieval failed, using product facts", { reason: (e as Error).message });
					fit = await templateFit(c.question, c.template, fromFacts, { common });
				}
				s.breakdown = { ...s.breakdown, templateFit: fit };
				c.template = fit.assigned;
			}

			const inserted = await ctx.db.keywords.insertBatch(
				ranked.map(([c, s]) => ({
					question: c.question,
					intent: c.intent,
					template: c.template,
					aiGap: s.breakdown.aiGap,
					score: s.breakdown.rank,
					scoreBreakdown: s.breakdown,
					sources: c.sources,
					runId: ctx.runId,
				})),
			);

			await ctx.db.audit.write({
				action: "research.batch",
				actor: ctx.actor,
				runId: ctx.runId,
				subjectType: "site",
				subjectId: site.id,
				detail: { candidates: inserted.length, discovered: counters.discovered, droppedDuplicates: counters.duplicates, droppedRejectedBefore: counters.rejectedBefore, droppedForbidden: counters.forbidden },
			});

			let slack = "skipped: nothing to approve";
			if (inserted.length > 0) {
				const result = await notifyBatchReady(ctx.secrets, { siteName: profile.name, count: inserted.length, top: inserted.map((k) => k.question) });
				slack = describeNotify(result);
				if (result.status !== "sent") ctx.log("slack notification not sent", { result: slack });
			}

			return {
				candidates: inserted.length,
				discovered: counters.discovered,
				droppedDuplicates: counters.duplicates,
				droppedRejectedBefore: counters.rejectedBefore,
				droppedForbidden: counters.forbidden,
				droppedUnfit: counters.unfit,
				keywordIds: inserted.map((k) => k.id),
				slack,
			};
		},
	});
}

export const jobs = [createResearchJob()];
