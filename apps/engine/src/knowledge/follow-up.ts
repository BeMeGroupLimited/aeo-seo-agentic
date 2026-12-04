import type { JobContext } from "../jobs/types.ts";

type FollowUpJob = "code-read" | "brand-pack";

/**
 * Queue the next job of an onboarding chain (crawl → code-read → brand-pack).
 * The rest of the chain travels in the next job's input. `code-read` is
 * skipped when the site has no connected repository.
 */
export async function queueFollowUps(ctx: JobContext, chain: readonly FollowUpJob[]): Promise<void> {
	let rest = [...chain];
	const repo = ctx.site.profile.repo;
	while (rest[0] === "code-read" && (repo.provider === "none" || !repo.connected)) rest = rest.slice(1);
	const [next, ...after] = rest;
	if (!next) return;
	await ctx.enqueue({ name: next, input: { followWith: after }, idempotencyKey: `after-${ctx.runId}` });
}
