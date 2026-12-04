/**
 * Linking module (MVP-lite): nightly internal-link maintenance. For each new
 * post, add a link to it from up to three older related posts (by the
 * Similarity port), update their drafts and re-upsert them to the store.
 * Every change is audited (`post.linked`) with the run id.
 *
 * Public interface:
 *   jobs: linking (nightly) { maxPerPost? }
 *   createLinkingJobs(ports)
 */
import { DraftSchema } from "@aeo/contracts";
import { z } from "zod";
import type { PostRecord } from "../db/repos/posts.ts";
import { defineJob, type JobDefinition } from "../jobs/types.ts";
import { draftOf, draftText, type PostContent } from "../writing/content.ts";
import { defaultContentPorts, type ContentPorts } from "../writing/ports.ts";

export const LINKING_JOB = "linking";
/** Below this, a post is not "related" enough to link from. */
const MIN_RELATED = 0.02;
const LOOKBACK_MS = 7 * 24 * 3600_000;

export function createLinkingJobs(ports: ContentPorts = defaultContentPorts): JobDefinition[] {
	const linking = defineJob({
		name: LINKING_JOB,
		description: "Add links to each new post from up to three older related posts, and re-publish those",
		schedule: "0 1 * * *",
		input: z.object({ maxPerPost: z.int().min(1).max(10).default(3) }),
		async handler(ctx) {
			const site = await ctx.db.site.get();
			const live = (await ctx.db.posts.list({ states: ["published", "refreshed"], limit: 500 })).filter((p) => p.publishedAt && p.url && draftOf(p));
			const since = ctx.clock.now().getTime() - LOOKBACK_MS;
			const fresh = live.filter((p) => new Date(p.publishedAt!).getTime() >= since && !(p.content as PostContent).linking);
			const changes: { from: string; to: string }[] = [];

			for (const target of fresh.sort((a, b) => a.publishedAt!.localeCompare(b.publishedAt!))) {
				const older = live.filter((p) => p.id !== target.id && p.publishedAt! < target.publishedAt!);
				const ranked = await ports.similarity.rank(
					ctx.db,
					draftText(draftOf(target)!),
					older.map((p) => ({ id: p.id, text: draftText(draftOf(p)!) })),
				);
				const from: string[] = [];
				for (const r of ranked) {
					if (from.length >= ctx.input.maxPerPost || r.similarity < MIN_RELATED) break;
					const source = await ctx.db.posts.get(r.id); // fresh copy: an earlier target may have changed it
					const draft = draftOf(source)!;
					if ([...draft.links.internal, ...draft.links.outbound].some((l) => l.href === target.url)) continue;
					const updated = DraftSchema.parse({ ...draft, links: { ...draft.links, internal: [...draft.links.internal, { href: target.url!, anchor: target.title ?? target.slug ?? target.url! }] } });
					await ctx.store().upsert(site, updated);
					await ctx.db.posts.updateContent(source.id, { content: { ...source.content, draft: updated } });
					await ctx.db.audit.write({
						action: "post.linked",
						actor: ctx.actor,
						runId: ctx.runId,
						subjectType: "post",
						subjectId: source.id,
						detail: { to: target.id, href: target.url, similarity: Number(r.similarity.toFixed(4)) },
					});
					from.push(source.id);
					changes.push({ from: source.id, to: target.id });
				}
				const t: PostRecord = await ctx.db.posts.get(target.id);
				await ctx.db.posts.updateContent(t.id, { content: { ...t.content, linking: { inboundFrom: from, at: ctx.clock.now().toISOString() } } });
			}
			return { newPosts: fresh.length, links: changes };
		},
	});
	return [linking] as JobDefinition[];
}

export const jobs: JobDefinition[] = createLinkingJobs();
