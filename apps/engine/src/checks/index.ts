/**
 * Checks module: the five gates (facts, rules, original, structure, review).
 * Each returns pass/fail with machine-readable reasons; every result is stored
 * in `checks` with the run id. A fail moves the post to held (publishing does
 * the transition).
 *
 * Public interface:
 *   runGates(ctx, ports, post, draft, { deterministicOnly }) → { pass, results }
 *   latestChecks(scope, postId) → latest stored result per gate
 * Thresholds come from `site.profile.gates` (GateThresholdsSchema defaults).
 */
import { GATES, type CheckRecord, type Draft, type GateName, type GateResult } from "@aeo/contracts";
import type { PostRecord } from "../db/repos/posts.ts";
import type { SiteScope } from "../db/scoped.ts";
import type { JobContext } from "../jobs/types.ts";
import type { JobDefinition } from "../jobs/types.ts";
import type { ContentPorts } from "../writing/ports.ts";
import { factsGate, originalGate, reviewGate, rulesGate, structureGate, type GateContext, type GateOutcome } from "./gates.ts";

export { JSON_LD_KNOWN, JSON_LD_PRIMARY, type GateOutcome } from "./gates.ts";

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
export async function runGates(ctx: JobContext, ports: ContentPorts, post: PostRecord, draft: Draft, opts: { deterministicOnly?: boolean } = {}): Promise<GateRun> {
	const g: GateContext = { ctx, ports, post, draft, thresholds: ctx.site.profile.gates, deterministicOnly: opts.deterministicOnly ?? false };
	const results: GateOutcome[] = [await factsGate(g), await rulesGate(g), await originalGate(g), await structureGate(g)];
	if (!g.deterministicOnly) results.push(await reviewGate(g));
	for (const r of results) {
		await ctx.db.checks.record({ postId: post.id, gate: r.gate, pass: r.pass, reasons: r.reasons, runId: ctx.runId });
	}
	return { pass: results.every((r) => r.pass), results };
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
