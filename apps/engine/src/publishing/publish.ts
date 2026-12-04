import { DraftSchema, type Site } from "@aeo/contracts";
import { localDate, type Clock } from "../clock.ts";
import type { PostRecord } from "../db/repos/posts.ts";
import type { SiteScope } from "../db/scoped.ts";
import type { JobContext } from "../jobs/types.ts";

export type PublishBlock = "paused" | "daily_cap";

/** Posts published on the site's current local day (any state now; unpublishing does not free a slot). */
export async function publishedToday(scope: SiteScope, site: Site, clock: Clock): Promise<number> {
	const now = clock.now();
	const today = localDate(now, site.profile.timeZone);
	const recent = await scope.posts.listPublishedSince(new Date(now.getTime() - 48 * 3600_000));
	return recent.filter((p) => p.publishedAt && localDate(new Date(p.publishedAt), site.profile.timeZone) === today).length;
}

/** Why publishing is blocked right now, or null. Reads the current profile, so a pause takes effect at once. */
export async function publishBlock(scope: SiteScope, clock: Clock): Promise<{ block: PublishBlock; detail: Record<string, unknown> } | null> {
	const site = await scope.site.get();
	if (site.profile.paused) return { block: "paused", detail: {} };
	const n = await publishedToday(scope, site, clock);
	if (n >= site.profile.dailyCap) return { block: "daily_cap", detail: { publishedToday: n, dailyCap: site.profile.dailyCap, day: localDate(clock.now(), site.profile.timeZone) } };
	return null;
}

/**
 * Publish one post (checked or held) through the store: upsert by slug, then
 * record the store id and URL on the post. The transition writes the audit
 * row with this run's id.
 */
export async function publishPost(ctx: JobContext, post: PostRecord): Promise<{ published: true; post: PostRecord } | { published: false; reason: PublishBlock; detail: Record<string, unknown> }> {
	const blocked = await publishBlock(ctx.db, ctx.clock);
	if (blocked) {
		await ctx.db.audit.write({ action: "publish.blocked", actor: ctx.actor, runId: ctx.runId, subjectType: "post", subjectId: post.id, detail: { reason: blocked.block, ...blocked.detail } });
		return { published: false, reason: blocked.block, detail: blocked.detail };
	}
	const draft = DraftSchema.parse(post.content.draft);
	const site = await ctx.db.site.get();
	const { id, url } = await ctx.store().upsert(site, draft);
	const updated = await ctx.db.posts.transition(post.id, "published", {
		actor: ctx.actor,
		runId: ctx.runId,
		patch: { storeId: id, url, publishedAt: ctx.clock.now() },
		detail: { storeId: id, url },
	});
	return { published: true, post: updated };
}
