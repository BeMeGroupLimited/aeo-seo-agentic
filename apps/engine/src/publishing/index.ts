/**
 * Publishing module: runs the gates after `write`, applies the pause switch
 * and the daily cap (site time zone), calls the store and records the store
 * id, URL and audit row with the run id.
 *
 * Public interface (jobs):
 *   check-and-publish { postId }  drafted → checked → published, or → held with reasons
 *   release { postId }            held → published after an operator edit (deterministic gates re-run)
 *   unpublish { postId }          published/refreshed → unpublished (store unpublish first)
 *   digest {}                     daily summary; audit row `digest.daily`, Slack when the site has a `slack-webhook` secret
 * Helpers: computeDigest, publishBlock, publishedToday.
 */
import { z } from "zod";
import { checkDraft, runGates } from "../checks/index.ts";
import { ConflictError } from "../errors.ts";
import { defineJob, type JobDefinition } from "../jobs/types.ts";
import { draftOf } from "../writing/content.ts";
import { defaultContentPorts, type ContentPorts } from "../writing/ports.ts";
import { CHECK_AND_PUBLISH_JOB } from "../writing/write.ts";
import { computeDigest, digestText } from "./digest.ts";
import { publishPost } from "./publish.ts";

export { computeDigest, digestText, startOfLocalDay } from "./digest.ts";
export { publishBlock, publishedToday, type PublishBlock } from "./publish.ts";

export const RELEASE_JOB = "release";
export const UNPUBLISH_JOB = "unpublish";
export const DIGEST_JOB = "digest";
export const SLACK_WEBHOOK_SECRET = "slack-webhook";

const PostInput = z.object({ postId: z.uuid() });

export function createPublishingJobs(ports: ContentPorts = defaultContentPorts): JobDefinition[] {
	const checkAndPublish = defineJob({
		name: CHECK_AND_PUBLISH_JOB,
		description: "Run the five gates on a drafted post, then publish it within the daily cap, or hold it with reasons",
		schedule: null,
		input: PostInput,
		async handler(ctx) {
			let post = await ctx.db.posts.get(ctx.input.postId);
			let gates: unknown = null;
			let checked: Record<string, unknown> = {};
			if (post.state === "drafted") {
				const draft = draftOf(post);
				if (!draft) {
					await ctx.db.checks.record({ postId: post.id, gate: "structure", pass: false, reasons: [{ code: "draft_invalid", message: "the stored draft does not match the draft schema" }], runId: ctx.runId });
					post = await ctx.db.posts.transition(post.id, "held", { actor: ctx.actor, runId: ctx.runId, reason: "draft_invalid", detail: { failingGates: ["structure"] } });
					return { postId: post.id, state: post.state };
				}
				// Gates, plus at most one self-revision when only the review gate failed (checks/index.ts).
				const run = await checkDraft(ctx, ports, post, draft);
				post = run.post;
				gates = run.results;
				checked = { attempts: run.attempts, revision: run.revision && { status: run.revision.status, fromScore: run.revision.fromScore, toScore: run.revision.toScore, kept: run.revision.kept ?? null, costUsd: run.revision.costUsd ?? 0 } };
				if (!run.pass) {
					const failing = run.results.filter((r) => !r.pass).map((r) => r.gate);
					post = await ctx.db.posts.transition(post.id, "held", { actor: ctx.actor, runId: ctx.runId, reason: "gates_failed", detail: { failingGates: failing, revised: run.revision?.status === "revised" } });
					return { postId: post.id, state: post.state, gates, ...checked };
				}
				post = await ctx.db.posts.transition(post.id, "checked", { actor: ctx.actor, runId: ctx.runId });
			}
			if (post.state !== "checked") return { postId: post.id, state: post.state, skipped: true };
			const res = await publishPost(ctx, post);
			if (!res.published) return { postId: post.id, state: post.state, gates, ...checked, published: false, blockedBy: res.reason, ...res.detail };
			return { postId: post.id, state: res.post.state, gates, ...checked, published: true, storeId: res.post.storeId, url: res.post.url };
		},
	});

	const release = defineJob({
		name: RELEASE_JOB,
		description: "Release a held post: re-run the deterministic gates, then publish it",
		schedule: null,
		input: PostInput,
		async handler(ctx) {
			const post = await ctx.db.posts.get(ctx.input.postId);
			if (post.state !== "held") throw new ConflictError(`post is ${post.state}, not held`);
			const draft = draftOf(post);
			if (!draft) throw new ConflictError("the held post has no valid draft; edit it first");
			const run = await runGates(ctx, ports, post, draft, { deterministicOnly: true });
			if (!run.pass) {
				await ctx.db.audit.write({ action: "post.release-refused", actor: ctx.actor, runId: ctx.runId, subjectType: "post", subjectId: post.id, detail: { failingGates: run.results.filter((r) => !r.pass).map((r) => r.gate) } });
				return { postId: post.id, state: post.state, released: false, gates: run.results };
			}
			const res = await publishPost(ctx, post);
			if (!res.published) return { postId: post.id, state: post.state, released: false, blockedBy: res.reason, ...res.detail };
			return { postId: post.id, state: res.post.state, released: true, url: res.post.url, storeId: res.post.storeId };
		},
	});

	const unpublish = defineJob({
		name: UNPUBLISH_JOB,
		description: "Take a published post down: store unpublish (the page 404s), then mark it unpublished",
		schedule: null,
		input: PostInput,
		async handler(ctx) {
			const post = await ctx.db.posts.get(ctx.input.postId);
			if (post.state === "unpublished") return { postId: post.id, state: post.state, alreadyUnpublished: true };
			if (post.state !== "published" && post.state !== "refreshed") throw new ConflictError(`post is ${post.state}; only a live post can be unpublished`);
			if (post.storeId) await ctx.store().unpublish(await ctx.db.site.get(), post.storeId);
			const updated = await ctx.db.posts.transition(post.id, "unpublished", { actor: ctx.actor, runId: ctx.runId, detail: { storeId: post.storeId, url: post.url } });
			return { postId: updated.id, state: updated.state };
		},
	});

	const digest = defineJob({
		name: DIGEST_JOB,
		description: "Daily summary of what went live, what was held and what it cost; posted to Slack when configured",
		schedule: "0 20 * * *",
		input: z.object({ day: z.iso.date().optional() }),
		async handler(ctx) {
			const site = await ctx.db.site.get();
			const d = await computeDigest(ctx.db, site, ctx.clock, ctx.input.day);
			let slack: "sent" | "not-configured" | "failed" = "not-configured";
			const webhook = await ctx.secrets.reveal(SLACK_WEBHOOK_SECRET);
			if (webhook) {
				try {
					const res = await fetch(webhook, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text: digestText(site, d) }) });
					slack = res.ok ? "sent" : "failed";
				} catch {
					slack = "failed";
				}
			}
			await ctx.db.audit.write({ action: "digest.daily", actor: ctx.actor, runId: ctx.runId, subjectType: "digest", subjectId: d.day, detail: { ...d, slack } });
			return { digest: d, slack };
		},
	});

	return [checkAndPublish, release, unpublish, digest] as JobDefinition[];
}

export const jobs: JobDefinition[] = createPublishingJobs();
