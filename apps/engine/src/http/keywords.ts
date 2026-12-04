/**
 * Keyword approval routes (spec stories 24, 26, 27). Mounted by createApp.
 * Every action is one request and returns the updated item.
 *
 *   GET   /api/sites/:id/keywords?status=&runId=&limit=&offset=   KeywordListResponse (ranked, with counts)
 *   GET   /api/sites/:id/keywords/:keywordId                      KeywordResponse
 *   PATCH /api/sites/:id/keywords/:keywordId                      KeywordEditRequest → KeywordResponse
 *   POST  /api/sites/:id/keywords/:keywordId/approve              KeywordResponse
 *   POST  /api/sites/:id/keywords/:keywordId/reject               KeywordResponse
 *   POST  /api/sites/:id/keywords/:keywordId/reopen               KeywordResponse (undo: back to new)
 *   POST  /api/sites/:id/keywords/bulk                            KeywordBulkRequest → KeywordBulkResponse
 *   GET   /api/sites/:id/backlog                                  BacklogResponse
 */
import {
	KeywordBulkRequestSchema,
	KeywordEditRequestSchema,
	KeywordListQuerySchema,
	type BacklogResponse,
	type KeywordBulkResponse,
	type KeywordListResponse,
	type KeywordResponse,
} from "@aeo/contracts";
import type { Context, Hono } from "hono";
import type { z } from "zod";
import * as approval from "../approval/index.ts";
import type { Clock } from "../clock.ts";
import type { Database } from "../db/scoped.ts";
import { NotFoundError, ValidationError } from "../errors.ts";
import type { SitesService } from "../sites/index.ts";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type OperatorApp = Hono<{ Variables: { operator: { id: string; email: string } } }>;

async function parseBody<S extends z.ZodType>(c: Context, schema: S): Promise<z.infer<S>> {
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

export function mountKeywordRoutes(app: OperatorApp, deps: { db: Database; sites: SitesService; clock: Clock }): void {
	const { db, sites, clock } = deps;

	/** The site-scoped data handle; 404 for an unknown site. */
	async function scopeOf(c: Context): Promise<ReturnType<Database["forSite"]>> {
		const id = c.req.param("id");
		if (!id || !UUID.test(id)) throw new NotFoundError("site");
		await sites.get(id);
		return db.forSite(id);
	}
	const keywordId = (c: Context) => {
		const id = c.req.param("keywordId");
		if (!id || !UUID.test(id)) throw new NotFoundError("keyword");
		return id;
	};
	const who = (c: Context<{ Variables: { operator: { id: string; email: string } } }>) => ({ actor: `operator:${c.get("operator").email}`, now: clock.now() });

	app.get("/api/sites/:id/keywords", async (c) => {
		const scope = await scopeOf(c);
		const parsed = KeywordListQuerySchema.safeParse(c.req.query());
		if (!parsed.success) throw new ValidationError("query is invalid", parsed.error.issues);
		return c.json((await approval.listKeywords(scope, parsed.data)) satisfies KeywordListResponse);
	});

	// Registered before the /:keywordId routes so "bulk" is never read as an id.
	app.post("/api/sites/:id/keywords/bulk", async (c) => {
		const scope = await scopeOf(c);
		const req = await parseBody(c, KeywordBulkRequestSchema);
		return c.json((await approval.bulk(scope, req, who(c))) satisfies KeywordBulkResponse);
	});

	app.get("/api/sites/:id/keywords/:keywordId", async (c) => {
		const scope = await scopeOf(c);
		return c.json({ keyword: await approval.getKeyword(scope, keywordId(c)) } satisfies KeywordResponse);
	});

	app.patch("/api/sites/:id/keywords/:keywordId", async (c) => {
		const scope = await scopeOf(c);
		const patch = await parseBody(c, KeywordEditRequestSchema);
		return c.json({ keyword: await approval.edit(scope, keywordId(c), patch, who(c)) } satisfies KeywordResponse);
	});

	app.post("/api/sites/:id/keywords/:keywordId/approve", async (c) => {
		const scope = await scopeOf(c);
		return c.json({ keyword: await approval.approve(scope, keywordId(c), who(c)) } satisfies KeywordResponse);
	});

	app.post("/api/sites/:id/keywords/:keywordId/reject", async (c) => {
		const scope = await scopeOf(c);
		return c.json({ keyword: await approval.reject(scope, keywordId(c), who(c)) } satisfies KeywordResponse);
	});

	app.post("/api/sites/:id/keywords/:keywordId/reopen", async (c) => {
		const scope = await scopeOf(c);
		return c.json({ keyword: await approval.reopen(scope, keywordId(c), who(c)) } satisfies KeywordResponse);
	});

	app.get("/api/sites/:id/backlog", async (c) => {
		const scope = await scopeOf(c);
		return c.json({ keywords: await approval.backlog(scope) } satisfies BacklogResponse);
	});
}
