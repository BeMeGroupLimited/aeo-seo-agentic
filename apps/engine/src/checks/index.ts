/**
 * Checks module: the five gates (facts, rules, original, structure, review).
 * Each returns pass/fail with machine-readable reasons; every result is stored
 * in `checks` with the run id. A fail moves the post to held (publishing does
 * the transition).
 *
 * Public interface:
 *   runGates(ctx, ports, post, draft, { deterministicOnly }) → { pass, results }
 *   checkDraft(ctx, ports, post, draft) → gates, plus at most ONE self-revision when review is
 *     the only failing gate and its score is at least `reviseMinScore`; all five gates then run again,
 *     the review anchored to the first one (anchoredScore); the better of the two drafts is kept
 *   REVIEW_RUBRIC (rubric.ts): the one rubric the writer, the reviser and the reviewer share
 *   latestChecks(scope, postId) → latest stored result per gate
 * Thresholds come from `site.profile.gates` (GateThresholdsSchema defaults).
 */
import { GATES, type CheckRecord, type Draft, type GateName, type GateResult } from "@aeo/contracts";
import type { PostRecord } from "../db/repos/posts.ts";
import type { SiteScope } from "../db/scoped.ts";
import type { JobContext } from "../jobs/types.ts";
import type { JobDefinition } from "../jobs/types.ts";
import { BudgetExceededError } from "../errors.ts";
import { briefOf, type PostContent } from "../writing/content.ts";
import type { ContentPorts } from "../writing/ports.ts";
import { reviseDraft, type ReviewNotes } from "../writing/revise.ts";
import { factsGate, originalGate, reviewGate, rulesGate, structureGate, type FixNote, type GateContext, type GateOutcome, type ReviewAnchor } from "./gates.ts";

export { anchoredScore, JSON_LD_KNOWN, JSON_LD_PRIMARY, type GateOutcome, type ReviewAnchor } from "./gates.ts";
export { CALIBRATION_EXAMPLES, REVIEW_RUBRIC, RUBRIC_IDS } from "./rubric.ts";

export const jobs: JobDefinition[] = [];

export interface GateRun {
	pass: boolean;
	results: GateOutcome[];
}

/**
 * Run the gates on a draft and record each result. With `deterministicOnly`
 * (release after an operator edit) the model checks are skipped: facts checks
 * chunk mapping only, rules the plain match only, and review is not re-run.
 */
export async function runGates(ctx: JobContext, ports: ContentPorts, post: PostRecord, draft: Draft, opts: { deterministicOnly?: boolean; anchor?: ReviewAnchor } = {}): Promise<GateRun> {
	const g: GateContext = { ctx, ports, post, draft, thresholds: ctx.site.profile.gates, deterministicOnly: opts.deterministicOnly ?? false, anchor: opts.anchor };
	const results: GateOutcome[] = [await factsGate(g), await rulesGate(g), await originalGate(g), await structureGate(g)];
	if (!g.deterministicOnly) results.push(await reviewGate(g));
	await recordGates(ctx, post, results);
	return { pass: results.every((r) => r.pass), results };
}

async function recordGates(ctx: JobContext, post: PostRecord, results: readonly GateOutcome[]): Promise<void> {
	for (const r of results) {
		await ctx.db.checks.record({ postId: post.id, gate: r.gate, pass: r.pass, reasons: r.reasons, runId: ctx.runId });
	}
}

/** The latest stored result of each gate for a post. */
export async function latestChecks(scope: SiteScope, postId: string): Promise<CheckRecord[]> {
	const rows = await scope.checks.listForPost(postId); // newest first
	const seen = new Set<string>();
	const out: CheckRecord[] = [];
	for (const r of rows) {
		if (seen.has(r.gate)) continue;
		seen.add(r.gate);
		out.push({ id: r.id, gate: r.gate as GateName, pass: r.pass, reasons: r.reasons as GateResult["reasons"], runId: r.runId, createdAt: r.createdAt.toISOString() });
	}
	return out.sort((a, b) => GATES.indexOf(a.gate) - GATES.indexOf(b.gate));
}

export function failingOf(checks: readonly CheckRecord[]): GateResult[] {
	return checks.filter((c) => !c.pass).map((c) => ({ gate: c.gate, pass: false, reasons: c.reasons }));
}

/** One pass of the gates, as the run output records it. */
export interface GateAttempt {
	attempt: number;
	pass: boolean;
	failing: GateName[];
	reviewScore: number | null;
}

/** Stored on the post (`content.revision`): it is also what stops a second revision. */
export interface RevisionRecord {
	status: "revised" | "skipped_budget" | "checks_stopped_budget";
	runId: string;
	at: string;
	fromScore: number;
	toScore: number | null;
	/** The reviewer's notes the revision worked from. */
	notes: ReviewNotes;
	/** What the reviser says it did for each numbered fix (the re-review verifies it). */
	fixNotes?: FixNote[];
	/** Which draft is the post's final one: the revision, or the original when the revision did worse. */
	kept?: "revised" | "original";
	/** Why the original was kept. */
	keptBecause?: string;
	previousDraft?: Draft;
	/** The revision that was not kept (when the original was). */
	rejectedDraft?: Draft;
	/** Deterministic issues left in the revised draft. */
	lint?: { code: string; message: string }[];
	costUsd?: number;
}

export interface CheckedDraft extends GateRun {
	post: PostRecord;
	draft: Draft;
	attempts: GateAttempt[];
	revision: RevisionRecord | null;
}

const summary = (attempt: number, run: GateRun): GateAttempt => ({
	attempt,
	pass: run.pass,
	failing: run.results.filter((r) => !r.pass).map((r) => r.gate),
	reviewScore: typeof run.results.find((r) => r.gate === "review")?.info?.score === "number" ? (run.results.find((r) => r.gate === "review")!.info!.score as number) : null,
});

/** The reviewer's notes when review is the only failing gate and the score is high enough to revise; else null. */
function revisable(ctx: JobContext, post: PostRecord, run: GateRun): ReviewNotes | null {
	const min = ctx.site.profile.gates.reviseMinScore;
	if (min === null || run.pass || post.content.revision || !briefOf(post)) return null;
	const failing = run.results.filter((r) => !r.pass);
	if (failing.length !== 1 || failing[0]!.gate !== "review") return null;
	const info = failing[0]!.info ?? {};
	const score = typeof info.score === "number" ? info.score : -1;
	if (score < min) return null;
	return {
		score,
		min: ctx.site.profile.gates.reviewMinScore,
		summary: String(info.summary ?? ""),
		criteria: Array.isArray(info.criteria) ? (info.criteria as ReviewNotes["criteria"]) : [],
		fixes: Array.isArray(info.fixes) ? (info.fixes as string[]) : [],
	};
}

/**
 * Why the revision is worse than the original, or null when it is not: it
 * fails a gate the original passed, or scores lower on review. A revision
 * that passes every gate is never worse.
 */
function worseBecause(first: GateRun, second: GateRun, firstScore: number, secondScore: number | null): string | null {
	if (second.pass) return null;
	const failedBefore = new Set(first.results.filter((r) => !r.pass).map((r) => r.gate));
	const newlyFailing = second.results.filter((r) => !r.pass && !failedBefore.has(r.gate)).map((r) => r.gate);
	if (newlyFailing.length) return `the revision fails ${newlyFailing.join(", ")}, which the original passed`;
	if (secondScore !== null && secondScore < firstScore) return `the revision scores ${secondScore} on review, below the original's ${firstScore}`;
	return null;
}

/**
 * Run the five gates; when only the review gate fails (score ≥ reviseMinScore)
 * and the post was never revised, revise the draft ONCE from the reviewer's
 * notes and run all five gates again, with the review anchored to the first
 * review (its fixes checked one by one; see anchoredScore). Both attempts are
 * recorded in `checks`. When the revision is worse (fails a gate the original
 * passed, or scores lower on review), the original draft is kept and its
 * gate results are recorded once more as the final ones; else the revision
 * is the final attempt. A budget stop during the revision leaves the first
 * attempt's result. Never more than one revision per post.
 */
export async function checkDraft(ctx: JobContext, ports: ContentPorts, post: PostRecord, draft: Draft): Promise<CheckedDraft> {
	const first = await runGates(ctx, ports, post, draft);
	const attempts = [summary(1, first)];
	const notes = revisable(ctx, post, first);
	if (!notes) return { ...first, post, draft, attempts, revision: null };

	const base = { runId: ctx.runId, at: ctx.clock.now().toISOString(), fromScore: notes.score, toScore: null, notes };
	const brief = briefOf(post)!;
	let revised;
	try {
		revised = await reviseDraft(ctx, ports, brief, draft, notes);
	} catch (e) {
		if (!(e instanceof BudgetExceededError)) throw e;
		const revision: RevisionRecord = { ...base, status: "skipped_budget" };
		const saved = await ctx.db.posts.updateContent(post.id, { content: { ...post.content, revision } satisfies PostContent });
		return { ...first, post: saved, draft, attempts, revision };
	}

	let revision: RevisionRecord = { ...base, status: "revised", fixNotes: revised.fixNotes, previousDraft: draft, lint: revised.lint, costUsd: revised.costUsd };
	let saved = await ctx.db.posts.updateContent(post.id, {
		title: revised.draft.title,
		content: { ...post.content, draft: revised.draft, stripped: [...((post.content.stripped as PostContent["stripped"]) ?? []), ...revised.stripped], revision } satisfies PostContent,
	});
	await ctx.db.audit.write({ action: "post.revised", actor: ctx.actor, runId: ctx.runId, subjectType: "post", subjectId: post.id, detail: { fromScore: notes.score, reason: "review_score_low" } });

	let second: GateRun;
	try {
		const anchor: ReviewAnchor = { first: { score: notes.score, summary: notes.summary, criteria: notes.criteria, fixes: notes.fixes }, fixNotes: revised.fixNotes };
		second = await runGates(ctx, ports, saved, revised.draft, { anchor });
	} catch (e) {
		if (!(e instanceof BudgetExceededError)) throw e;
		revision = { ...revision, status: "checks_stopped_budget" };
		saved = await ctx.db.posts.updateContent(post.id, { content: { ...saved.content, revision } });
		return { ...first, post: saved, draft: revised.draft, attempts, revision };
	}
	attempts.push(summary(2, second));
	revision = { ...revision, toScore: attempts[1]!.reviewScore };
	const worse = worseBecause(first, second, notes.score, attempts[1]!.reviewScore);
	if (worse) {
		// Keep the better draft: the original and its outcome stand, recorded once more as the final checks.
		revision = { ...revision, kept: "original", keptBecause: worse, rejectedDraft: revised.draft };
		saved = await ctx.db.posts.updateContent(post.id, { title: draft.title, content: { ...saved.content, draft, revision } });
		await recordGates(ctx, saved, first.results);
		await ctx.db.audit.write({ action: "post.revision-not-kept", actor: ctx.actor, runId: ctx.runId, subjectType: "post", subjectId: post.id, detail: { fromScore: notes.score, toScore: revision.toScore, reason: worse } });
		return { ...first, post: saved, draft, attempts, revision };
	}
	revision = { ...revision, kept: "revised" };
	saved = await ctx.db.posts.updateContent(post.id, { content: { ...saved.content, revision } });
	return { ...second, post: saved, draft: revised.draft, attempts, revision };
}
