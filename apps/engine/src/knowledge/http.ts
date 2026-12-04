import {
	BrandPackPutRequestSchema,
	ChunkListQuerySchema,
	NoteCreateRequestSchema,
	NoteUpdateRequestSchema,
	RepoConnectRequestSchema,
	type BrandPackApproveResponse,
	type BrandPackResponse,
	type ChunkListResponse,
	type ChunkResponse,
	type KnowledgeStatusResponse,
	type OnboardResponse,
} from "@aeo/contracts";
import type { Context, Hono } from "hono";
import { randomUUID } from "node:crypto";
import type { z } from "zod";
import type { Clock } from "../clock.ts";
import type { Database } from "../db/scoped.ts";
import { NotFoundError, ValidationError } from "../errors.ts";
import { verifyHmacSignature } from "../http/hmac.ts";
import type { JobQueue } from "../jobs/queue.ts";
import type { Secrets } from "../secrets/index.ts";
import type { SitesService } from "../sites/index.ts";
import { approveBrandPack, editBrandPack, getBrandPack } from "./brand-pack.ts";
import { knowledgePorts } from "./ports.ts";
import { parseGithubUrl } from "./repo-source.ts";
import { enqueueOnboarding, setupBlockers } from "./setup.ts";

/**
 * Knowledge routes for the admin UI (all need an operator session), plus the
 * GitHub push webhook (HMAC-verified, no session). Mounted by `createApp`.
 */
export interface KnowledgeRouteDeps {
	db: Database;
	clock: Clock;
	sites: SitesService;
	secrets: Secrets;
	queue: JobQueue;
	log?: (message: string, data?: Record<string, unknown>) => void;
}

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

const param = (c: Context, name: string, what: string) => {
	const v = c.req.param(name);
	if (!v || !UUID.test(v)) throw new NotFoundError(what);
	return v;
};

// The session middleware sets `operator`; the webhook route has none.
const actorOf = (c: Context) => `operator:${(c.get("operator" as never) as { email: string }).email}`;

export function registerKnowledgeRoutes(app: Hono<any>, deps: KnowledgeRouteDeps) {
	const { db, clock, sites, secrets, queue } = deps;
	const base = "/api/sites/:id/knowledge";

	/** Notes and approved packs are embedded by the worker (the API process never loads the model). */
	const queueEmbed = (siteId: string) => queue.enqueue({ siteId, job: "knowledge-embed", input: {}, idempotencyKey: `embed-${randomUUID()}`, trigger: "event" });

	app.get(`${base}/chunks`, async (c) => {
		const id = param(c, "id", "site");
		await sites.get(id);
		const q = ChunkListQuerySchema.safeParse(c.req.query());
		if (!q.success) throw new ValidationError("query is invalid", q.error.issues);
		const res = await db.forSite(id).kbChunks.search(q.data);
		return c.json(res satisfies ChunkListResponse);
	});

	app.delete(`${base}/chunks/:chunkId`, async (c) => {
		const id = param(c, "id", "site");
		const chunkId = param(c, "chunkId", "knowledge chunk");
		const scope = db.forSite(id);
		const chunk = await scope.kbChunks.get(chunkId);
		await scope.kbChunks.delete(chunkId);
		await scope.audit.write({ action: "knowledge.chunk-deleted", actor: actorOf(c), subjectType: "kb_chunk", subjectId: chunkId, detail: { source: chunk.source, sourceRef: chunk.sourceRef } });
		return c.json({ ok: true });
	});

	app.post(`${base}/notes`, async (c) => {
		const id = param(c, "id", "site");
		await sites.get(id);
		const req = await body(c, NoteCreateRequestSchema);
		const scope = db.forSite(id);
		const chunk = await scope.kbChunks.create({ source: "human", text: req.text, sourceRef: "note", meta: { title: req.title ?? null, author: actorOf(c) } });
		await scope.audit.write({ action: "knowledge.note-added", actor: actorOf(c), subjectType: "kb_chunk", subjectId: chunk.id });
		await queueEmbed(id);
		return c.json({ chunk: await scope.kbChunks.get(chunk.id) } satisfies ChunkResponse, 201);
	});

	app.patch(`${base}/notes/:chunkId`, async (c) => {
		const id = param(c, "id", "site");
		const chunkId = param(c, "chunkId", "note");
		const req = await body(c, NoteUpdateRequestSchema);
		const scope = db.forSite(id);
		const current = await scope.kbChunks.get(chunkId);
		if (current.source !== "human") throw new ValidationError("only operator notes (source human) can be edited; delete other chunks instead");
		const meta = req.title !== undefined ? { ...current.meta, title: req.title } : undefined;
		await scope.kbChunks.update(chunkId, { text: req.text, meta });
		await scope.audit.write({ action: "knowledge.note-edited", actor: actorOf(c), subjectType: "kb_chunk", subjectId: chunkId });
		if (req.text !== undefined) await queueEmbed(id);
		return c.json({ chunk: await scope.kbChunks.get(chunkId) } satisfies ChunkResponse);
	});

	app.delete(`${base}/notes/:chunkId`, async (c) => {
		const id = param(c, "id", "site");
		const chunkId = param(c, "chunkId", "note");
		const scope = db.forSite(id);
		const current = await scope.kbChunks.get(chunkId);
		if (current.source !== "human") throw new NotFoundError("note");
		await scope.kbChunks.delete(chunkId);
		await scope.audit.write({ action: "knowledge.note-deleted", actor: actorOf(c), subjectType: "kb_chunk", subjectId: chunkId });
		return c.json({ ok: true });
	});

	app.get(`${base}/brand-pack`, async (c) => {
		const id = param(c, "id", "site");
		await sites.get(id);
		return c.json({ brandPack: await getBrandPack(db, id) } satisfies BrandPackResponse);
	});

	app.put(`${base}/brand-pack`, async (c) => {
		const id = param(c, "id", "site");
		await sites.get(id);
		const req = await body(c, BrandPackPutRequestSchema);
		return c.json({ brandPack: await editBrandPack(db, id, req.content, actorOf(c), clock.now()) } satisfies BrandPackResponse);
	});

	app.post(`${base}/brand-pack/approve`, async (c) => {
		const id = param(c, "id", "site");
		const site = await sites.get(id);
		const res = await approveBrandPack(db, site, actorOf(c), clock.now());
		await queueEmbed(id);
		return c.json(res satisfies BrandPackApproveResponse);
	});

	app.put(`${base}/repo`, async (c) => {
		const id = param(c, "id", "site");
		await sites.get(id);
		const req = await body(c, RepoConnectRequestSchema);
		if (req.provider === "local" && knowledgePorts().env.NODE_ENV === "production") {
			throw new ValidationError("a local repository path is for development only and is refused in production");
		}
		if (req.provider === "github") {
			parseGithubUrl(req.url);
			if (!(await secrets.forSite(id).reveal("github-token"))) throw new ValidationError("store a read-only GitHub token first: PUT /api/sites/:id/secrets/github-token");
		}
		const repo =
			req.provider === "github"
				? { provider: "github" as const, url: req.url.replace(/\.git\/?$|\/$/, ""), path: null, connected: true }
				: req.provider === "local"
					? { provider: "local" as const, url: null, path: req.path, connected: true }
					: { provider: "none" as const, url: null, path: null, connected: false };
		const site = await sites.update(id, { repo }, actorOf(c));
		return c.json({ site });
	});

	app.post(`${base}/onboard`, async (c) => {
		const id = param(c, "id", "site");
		const site = await sites.get(id);
		const queued = await enqueueOnboarding(queue, site, `onboard-${randomUUID()}`);
		await db.forSite(id).audit.write({ action: "knowledge.onboard", actor: actorOf(c), subjectType: "site", subjectId: id, detail: { queued } });
		const [run] = await db.forSite(id).runs.list({ job: "crawl", limit: 1 });
		return c.json({ run: run ?? null, queued } satisfies OnboardResponse, 202);
	});

	app.get(`${base}/status`, async (c) => {
		const id = param(c, "id", "site");
		const site = await sites.get(id);
		const scope = db.forSite(id);
		const last = async (job: string) => (await scope.runs.list({ job, limit: 1 }))[0] ?? null;
		const pack = await scope.brandPack.get();
		const res: KnowledgeStatusResponse = {
			counts: await scope.kbChunks.countsBySource(),
			pendingEmbeddings: await scope.kbChunks.countNeedingEmbedding(knowledgePorts().embedder.id),
			lastCrawl: await last("crawl"),
			lastCodeRead: await last("code-read"),
			lastBrandPack: await last("brand-pack"),
			brandPack: pack?.status ?? null,
			repo: site.profile.repo,
			setupBlockers: await setupBlockers(db, site),
		};
		return c.json(res);
	});

	// --- GitHub push webhook: content type application/json, secret in the site's `github-webhook` secret.
	app.post("/api/webhooks/github/:id", async (c) => {
		const id = param(c, "id", "site");
		const site = await sites.get(id);
		const raw = await c.req.text();
		const secret = await secrets.forSite(id).reveal("github-webhook");
		const scope = db.forSite(id);
		if (!secret || !verifyHmacSignature({ secret, payload: raw, signature: c.req.header("x-hub-signature-256") })) {
			await scope.audit.write({ action: "webhook.rejected", actor: "system", subjectType: "webhook", subjectId: "github", detail: { reason: secret ? "bad signature" : "no webhook secret" } });
			return c.json({ error: { code: "unauthorized", message: "invalid signature" } }, 401);
		}
		const event = c.req.header("x-github-event") ?? "";
		if (event === "ping") return c.json({ ok: true, event });
		if (event !== "push") return c.json({ ok: true, ignored: event });
		let payload: { ref?: string; after?: string; repository?: { default_branch?: string; html_url?: string } };
		try {
			payload = JSON.parse(raw);
		} catch {
			throw new ValidationError("payload is not JSON");
		}
		const branch = payload.repository?.default_branch ?? "main";
		if (payload.ref !== `refs/heads/${branch}`) return c.json({ ok: true, ignored: payload.ref ?? "no ref" });
		const repo = site.profile.repo;
		if (repo.provider === "none" || !repo.connected) return c.json({ ok: true, ignored: "repository not connected" });
		const commit = /^[0-9a-f]{40}$/.test(payload.after ?? "") ? payload.after! : undefined;
		const idempotencyKey = commit ? `push-${commit}` : `push-${randomUUID()}`;
		await scope.audit.write({ action: "webhook.push", actor: "system", subjectType: "webhook", subjectId: "github", detail: { ref: payload.ref, commit } });
		await queue.enqueue({ siteId: id, job: "code-read", input: commit ? { commit } : {}, idempotencyKey, trigger: "event" });
		return c.json({ ok: true, queued: "code-read" }, 202);
	});
}
