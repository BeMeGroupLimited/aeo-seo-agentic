/**
 * Posts, held queue, unpublish and digest routes for the admin UI. Shapes are
 * in @aeo/contracts (writing.ts). Release and unpublish run as jobs, because a
 * reader-visible transition needs a run id for the audit log; the response
 * carries the run (202), and with the inline queue it has already finished.
 */
import {
	DigestQuerySchema,
	DraftSchema,
	HeldEditRequestSchema,
	PostActionRequestSchema,
	PostListQuerySchema,
	type DigestResponse,
	type PostDetailResponse,
	type PostListResponse,
	type RunResponse,
} from "@aeo/contracts";
import type { Context, Hono } from "hono";
import { randomUUID } from "node:crypto";
import type { z } from "zod";
import { failingOf, latestChecks } from "../checks/index.ts";
import type { Clock } from "../clock.ts";
import type { PostRecord } from "../db/repos/posts.ts";
import type { Database, SiteScope } from "../db/scoped.ts";
import { ConflictError, NotFoundError, ValidationError } from "../errors.ts";
import type { JobQueue } from "../jobs/queue.ts";
import { computeDigest, publishBlock, RELEASE_JOB, UNPUBLISH_JOB } from "../publishing/index.ts";
import type { SitesService } from "../sites/index.ts";
import { briefOf, draftOf } from "../writing/content.ts";

export interface PostRoutesDeps {
	db: Database;
	clock: Clock;
	sites: SitesService;
	queue: JobQueue;
}

type Vars = { operator: { id: string; email: string } };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function body<S extends z.ZodType>(c: Context, schema: S): Promise<z.infer<S>> {
	let raw: unknown;
	try {
		const text = await c.req.text();
		raw = text.trim() === "" ? {} : JSON.parse(text);
	} catch {
		throw new ValidationError("request body is not valid JSON");
	}
	const parsed = schema.safeParse(raw);
	if (!parsed.success) throw new ValidationError("request body is invalid", parsed.error.issues);
	return parsed.data;
}

const toPost = (p: PostRecord) => {
	const { content: _content, ...post } = p;
	return post;
};

export function registerPostRoutes(app: Hono<{ Variables: Vars }>, deps: PostRoutesDeps) {
	const { db, clock, sites, queue } = deps;
	const actor = (c: Context<{ Variables: Vars }>) => `operator:${c.get("operator").email}`;

	async function scoped(c: Context): Promise<{ siteId: string; scope: SiteScope }> {
		const siteId = c.req.param("id");
		if (!siteId || !UUID.test(siteId)) throw new NotFoundError("site");
		await sites.get(siteId);
		return { siteId, scope: db.forSite(siteId) };
	}
	async function postOf(c: Context, scope: SiteScope): Promise<PostRecord> {
		const id = c.req.param("postId");
		if (!id || !UUID.test(id)) throw new NotFoundError("post");
		return scope.posts.get(id);
	}
	async function detail(scope: SiteScope, post: PostRecord): Promise<PostDetailResponse> {
		const checks = await latestChecks(scope, post.id);
		return { post: toPost(post), brief: briefOf(post), draft: draftOf(post), checks, failing: failingOf(checks) };
	}
	async function runAsJob(c: Context<{ Variables: Vars }>, siteId: string, scope: SiteScope, job: string, postId: string) {
		const req = await body(c, PostActionRequestSchema);
		const idempotencyKey = req.idempotencyKey ?? `op-${randomUUID()}`;
		const input = { postId };
		const { run, created } = await scope.runs.insertOrGet({ job, idempotencyKey, trigger: "operator", input, createdAt: clock.now() });
		if (created) {
			await scope.audit.write({ action: `post.${job}-requested`, actor: actor(c), runId: run.id, subjectType: "post", subjectId: postId });
			await queue.enqueue({ siteId, job, input, idempotencyKey, trigger: "operator" });
		}
		return c.json({ run: await scope.runs.get(run.id) } satisfies RunResponse, 202);
	}

	app.get("/api/sites/:id/posts", async (c) => {
		const { scope } = await scoped(c);
		const q = PostListQuerySchema.safeParse(c.req.query());
		if (!q.success) throw new ValidationError("query is invalid", q.error.issues);
		const posts = await scope.posts.list({ states: q.data.state, limit: q.data.limit });
		const out: PostListResponse["posts"] = [];
		for (const p of posts) {
			const failing = p.state === "held" ? failingOf(await latestChecks(scope, p.id)) : [];
			const template = draftOf(p)?.template ?? briefOf(p)?.template ?? null;
			out.push({ ...toPost(p), failingGates: failing.map((f) => f.gate), template, failing });
		}
		return c.json({ posts: out } satisfies PostListResponse);
	});

	app.get("/api/sites/:id/posts/:postId", async (c) => {
		const { scope } = await scoped(c);
		return c.json(await detail(scope, await postOf(c, scope)));
	});

	/** Edit a held post's draft (validated). The post stays held until released. */
	app.put("/api/sites/:id/posts/:postId/draft", async (c) => {
		const { scope } = await scoped(c);
		const post = await postOf(c, scope);
		if (post.state !== "held") throw new ConflictError(`only a held post can be edited (this one is ${post.state})`);
		const req = await body(c, HeldEditRequestSchema);
		const draft = DraftSchema.parse(req.draft);
		if (await scope.posts.findBySlug(draft.slug, { exceptId: post.id })) throw new ConflictError(`another post already uses the slug ${draft.slug}`);
		const updated = await scope.posts.updateContent(post.id, { slug: draft.slug, title: draft.title, content: { ...post.content, draft } });
		await scope.audit.write({ action: "post.edited", actor: actor(c), subjectType: "post", subjectId: post.id, detail: { slug: draft.slug, title: draft.title } });
		return c.json(await detail(scope, updated));
	});

	/** Release a held post: re-run the deterministic gates, then publish (a `release` run). 409 when paused or at the daily cap. */
	app.post("/api/sites/:id/posts/:postId/release", async (c) => {
		const { siteId, scope } = await scoped(c);
		const post = await postOf(c, scope);
		if (post.state !== "held") throw new ConflictError(`only a held post can be released (this one is ${post.state})`);
		const blocked = await publishBlock(scope, clock);
		if (blocked) throw new ConflictError(blocked.block === "paused" ? "the site is paused; resume it to publish" : "the daily cap is reached; release again tomorrow", { reason: blocked.block, ...blocked.detail });
		return runAsJob(c, siteId, scope, RELEASE_JOB, post.id);
	});

	app.post("/api/sites/:id/posts/:postId/drop", async (c) => {
		const { scope } = await scoped(c);
		const post = await postOf(c, scope);
		if (post.state !== "held") throw new ConflictError(`only a held post can be dropped (this one is ${post.state})`);
		const updated = await scope.posts.transition(post.id, "dropped", { actor: actor(c), reason: "dropped by operator" });
		return c.json(await detail(scope, updated));
	});

	/** One-click unpublish (an `unpublish` run). */
	app.post("/api/sites/:id/posts/:postId/unpublish", async (c) => {
		const { siteId, scope } = await scoped(c);
		const post = await postOf(c, scope);
		if (post.state !== "published" && post.state !== "refreshed") throw new ConflictError(`only a live post can be unpublished (this one is ${post.state})`);
		return runAsJob(c, siteId, scope, UNPUBLISH_JOB, post.id);
	});

	app.get("/api/sites/:id/digest", async (c) => {
		const { siteId, scope } = await scoped(c);
		const q = DigestQuerySchema.safeParse(c.req.query());
		if (!q.success) throw new ValidationError("query is invalid", q.error.issues);
		const site = await sites.get(siteId);
		return c.json({ digest: await computeDigest(scope, site, clock, q.data.day) } satisfies DigestResponse);
	});
}
