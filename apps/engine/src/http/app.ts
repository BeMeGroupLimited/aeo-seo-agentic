/**
 * HTTP API v1 for the admin UI. Request and response shapes come from
 * @aeo/contracts. Everything under /api except health, auth config, login and
 * dev login needs an operator session.
 */
import {
	AuditListQuerySchema,
	LoginRequestSchema,
	RunListQuerySchema,
	RunNowRequestSchema,
	SecretKindSchema,
	SecretPutRequestSchema,
	SiteCreateRequestSchema,
	SiteUpdateRequestSchema,
	type AuditListResponse,
	type AuthConfigResponse,
	type JobListResponse,
	type RunListResponse,
	type RunResponse,
	type SecretListResponse,
	type SessionResponse,
	type SiteListResponse,
	type SiteResponse,
	type SpendResponse,
} from "@aeo/contracts";
import { Hono, type Context } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { SESSION_COOKIE, type Auth } from "../auth/index.ts";
import { startOfMonthInZone, type Clock } from "../clock.ts";
import type { Database } from "../db/scoped.ts";
import { EngineError, NotFoundError, ValidationError } from "../errors.ts";
import type { JobQueue } from "../jobs/queue.ts";
import type { JobDefinition } from "../jobs/types.ts";
import type { Secrets } from "../secrets/index.ts";
import type { SitesService } from "../sites/index.ts";
import { mountKeywordRoutes } from "./keywords.ts";
import { registerInternalRoutes } from "./internal.ts";
import { registerPostRoutes } from "./posts.ts";
import { registerStoreStatusRoute } from "./store-status.ts";
import { registerKnowledgeRoutes } from "../knowledge/http.ts";
import { mountAdminStatic } from "./admin-static.ts";

export interface AppDeps {
	db: Database;
	clock: Clock;
	auth: Auth;
	sites: SitesService;
	secrets: Secrets;
	queue: JobQueue;
	jobs: ReadonlyMap<string, JobDefinition>;
	devLogin: boolean;
	/** Set Secure on cookies: "auto" follows the request scheme (and X-Forwarded-Proto when trustProxy). */
	cookieSecure: "auto" | boolean;
	/** Trust X-Forwarded-For / X-Forwarded-Proto from a reverse proxy (Caddy). */
	trustProxy: boolean;
	log?: (message: string, data?: Record<string, unknown>) => void;
	/** Key for the per-site internal tokens (site containers' live profile); null turns /internal/* off. */
	internalKey?: string | null;
}

type Vars = { operator: { id: string; email: string } };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PUBLIC_PATHS = new Set(["/api/health", "/api/auth/config", "/api/auth/login", "/api/auth/dev-login"]);

function apiError(c: Context, status: number, code: string, message: string, details?: unknown) {
	return c.json({ error: { code, message, ...(details === undefined ? {} : { details }) } }, status as 400);
}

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

function query<S extends z.ZodType>(c: Context, schema: S): z.infer<S> {
	const parsed = schema.safeParse(c.req.query());
	if (!parsed.success) throw new ValidationError("query is invalid", parsed.error.issues);
	return parsed.data;
}

export function createApp(deps: AppDeps) {
	const { db, clock, auth, sites, secrets, queue, jobs } = deps;
	const log = deps.log ?? (() => {});
	const app = new Hono<{ Variables: Vars }>();

	const clientKey = (c: Context): string => {
		if (deps.trustProxy) {
			const xff = c.req.header("x-forwarded-for");
			if (xff) return xff.split(",")[0]!.trim();
		}
		const env = c.env as { incoming?: { socket?: { remoteAddress?: string } } } | undefined;
		return env?.incoming?.socket?.remoteAddress ?? "local";
	};
	const isSecure = (c: Context): boolean => {
		if (deps.cookieSecure !== "auto") return deps.cookieSecure;
		if (deps.trustProxy && c.req.header("x-forwarded-proto") === "https") return true;
		return new URL(c.req.url).protocol === "https:";
	};
	const setSession = (c: Context, token: string, expiresAt: Date) =>
		setCookie(c, SESSION_COOKIE, token, { httpOnly: true, secure: isSecure(c), sameSite: "Lax", path: "/", expires: expiresAt });
	const actor = (c: Context<{ Variables: Vars }>) => `operator:${c.get("operator").email}`;
	const siteIdParam = (c: Context) => {
		const id = c.req.param("id");
		if (!id || !UUID.test(id)) throw new NotFoundError("site");
		return id;
	};

	app.onError((err, c) => {
		if (err instanceof EngineError) return apiError(c, err.httpStatus, err.code, err.message, err.details);
		log("unhandled API error", { error: err.message, stack: err.stack });
		return apiError(c, 500, "internal", "internal error");
	});
	app.notFound((c) => apiError(c, 404, "not_found", "no such route"));

	// CSRF defence: browsers cannot send a cross-site JSON request without a CORS preflight, which we never allow.
	app.use("/api/*", async (c, next) => {
		if (!["GET", "HEAD", "OPTIONS"].includes(c.req.method)) {
			const type = c.req.header("content-type") ?? "";
			if (!type.toLowerCase().startsWith("application/json")) {
				return apiError(c, 415, "unsupported_media_type", "send Content-Type: application/json");
			}
		}
		await next();
	});

	app.use("/api/*", async (c, next) => {
		if (PUBLIC_PATHS.has(c.req.path) || c.req.path.startsWith("/api/webhooks/")) return next();
		const operator = await auth.session(getCookie(c, SESSION_COOKIE));
		if (!operator) return apiError(c, 401, "unauthorized", "log in first");
		c.set("operator", operator);
		await next();
	});

	// --- health and auth

	app.get("/api/health", async (c) => {
		const up = await db.ping();
		return c.json({ ok: up, db: up ? "up" : "down" }, up ? 200 : 503);
	});

	app.get("/api/auth/config", (c) => c.json({ devLogin: deps.devLogin } satisfies AuthConfigResponse));

	app.post("/api/auth/login", async (c) => {
		const req = await body(c, LoginRequestSchema);
		const result = await auth.login({ email: req.email, code: req.code, clientKey: clientKey(c), userAgent: c.req.header("user-agent") ?? null });
		if (!result.ok) {
			return result.reason === "rate_limited"
				? apiError(c, 429, "rate_limited", "too many login attempts; wait and try again")
				: apiError(c, 401, "unauthorized", "email or code is wrong");
		}
		setSession(c, result.token, result.expiresAt);
		return c.json({ operator: result.operator } satisfies SessionResponse);
	});

	app.post("/api/auth/dev-login", async (c) => {
		if (!deps.devLogin) return apiError(c, 404, "not_found", "no such route");
		const s = await auth.devLogin(c.req.header("user-agent") ?? null);
		setSession(c, s.token, s.expiresAt);
		return c.json({ operator: s.operator } satisfies SessionResponse);
	});

	app.post("/api/auth/logout", async (c) => {
		await auth.logout(getCookie(c, SESSION_COOKIE));
		deleteCookie(c, SESSION_COOKIE, { path: "/" });
		return c.json({ ok: true });
	});

	app.get("/api/auth/me", (c) => c.json({ operator: c.get("operator") } satisfies SessionResponse));

	// --- sites

	app.get("/api/sites", async (c) => c.json({ sites: await sites.list() } satisfies SiteListResponse));

	app.post("/api/sites", async (c) => {
		const req = await body(c, SiteCreateRequestSchema);
		const site = await sites.create(req, actor(c));
		return c.json({ site } satisfies SiteResponse, 201);
	});

	app.get("/api/sites/:id", async (c) => c.json({ site: await sites.get(siteIdParam(c)) } satisfies SiteResponse));

	app.patch("/api/sites/:id", async (c) => {
		const req = await body(c, SiteUpdateRequestSchema);
		return c.json({ site: await sites.update(siteIdParam(c), req.profile, actor(c)) } satisfies SiteResponse);
	});

	app.post("/api/sites/:id/pause", async (c) => c.json({ site: await sites.setPaused(siteIdParam(c), true, actor(c)) } satisfies SiteResponse));
	app.post("/api/sites/:id/resume", async (c) => c.json({ site: await sites.setPaused(siteIdParam(c), false, actor(c)) } satisfies SiteResponse));

	// --- runs and jobs

	app.get("/api/sites/:id/runs", async (c) => {
		const id = siteIdParam(c);
		await sites.get(id);
		const q = query(c, RunListQuerySchema);
		const runs = await db.forSite(id).runs.list({ limit: q.limit, job: q.job, before: q.before ? new Date(q.before) : undefined });
		return c.json({ runs } satisfies RunListResponse);
	});

	app.get("/api/sites/:id/runs/:runId", async (c) => {
		const id = siteIdParam(c);
		const runId = c.req.param("runId");
		if (!UUID.test(runId)) throw new NotFoundError("run");
		return c.json({ run: await db.forSite(id).runs.get(runId) } satisfies RunResponse);
	});

	app.get("/api/sites/:id/jobs", async (c) => {
		await sites.get(siteIdParam(c));
		const list = [...jobs.values()].map((j) => ({ name: j.name, schedule: j.schedule, description: j.description }));
		return c.json({ jobs: list } satisfies JobListResponse);
	});

	app.post("/api/sites/:id/jobs/:name/run", async (c) => {
		const id = siteIdParam(c);
		const name = c.req.param("name");
		const def = jobs.get(name);
		if (!def) throw new NotFoundError(`job ${name}`);
		const req = await body(c, RunNowRequestSchema);
		const input = def.input.safeParse(req.input);
		if (!input.success) throw new ValidationError(`invalid input for job ${name}`, input.error.issues);
		await sites.get(id);
		const scope = db.forSite(id);
		const idempotencyKey = req.idempotencyKey ?? `op-${randomUUID()}`;
		const { run, created } = await scope.runs.insertOrGet({ job: name, idempotencyKey, trigger: "operator", input: input.data, createdAt: clock.now() });
		if (created) {
			await scope.audit.write({ action: "job.run-now", actor: actor(c), runId: run.id, subjectType: "job", subjectId: name });
			await queue.enqueue({ siteId: id, job: name, input: input.data as Record<string, unknown>, idempotencyKey, trigger: "operator" });
		}
		return c.json({ run: await scope.runs.get(run.id) } satisfies RunResponse, 202);
	});

	// --- audit and spend

	app.get("/api/sites/:id/audit", async (c) => {
		const id = siteIdParam(c);
		await sites.get(id);
		const q = query(c, AuditListQuerySchema);
		const entries = await db.forSite(id).audit.list({ limit: q.limit, before: q.before ? new Date(q.before) : undefined });
		return c.json({ entries } satisfies AuditListResponse);
	});

	app.get("/api/sites/:id/spend", async (c) => {
		const id = siteIdParam(c);
		const site = await sites.get(id);
		const scope = db.forSite(id);
		const { start, month } = startOfMonthInZone(clock.now(), site.profile.timeZone);
		const spend = await scope.runs.spendSince(start);
		const alerts = await scope.alerts.list({ since: start, limit: 20 });
		const monthToDateUsd = spend.totalMicros / 1_000_000;
		const res: SpendResponse = {
			month,
			timeZone: site.profile.timeZone,
			monthToDateUsd,
			monthlyBudgetUsd: site.profile.monthlyBudgetUsd,
			remainingUsd: Math.max(0, site.profile.monthlyBudgetUsd - monthToDateUsd),
			budgetReached: monthToDateUsd >= site.profile.monthlyBudgetUsd,
			byJob: spend.byJob.map((j) => ({ job: j.job, runs: j.runs, costUsd: j.costMicros / 1_000_000 })),
			alerts,
		};
		return c.json(res);
	});

	// --- secrets (values are write-only over HTTP)

	app.get("/api/sites/:id/secrets", async (c) => {
		const id = siteIdParam(c);
		await sites.get(id);
		const list = await secrets.forSite(id).list();
		return c.json({ secrets: list.map((s) => ({ kind: s.kind, keyVersion: s.keyVersion, updatedAt: s.updatedAt.toISOString() })) } satisfies SecretListResponse);
	});

	app.put("/api/sites/:id/secrets/:kind", async (c) => {
		const id = siteIdParam(c);
		const kind = SecretKindSchema.safeParse(c.req.param("kind"));
		if (!kind.success) throw new ValidationError("secret kind must be lowercase letters, digits, - or _");
		await sites.get(id);
		const req = await body(c, SecretPutRequestSchema);
		await secrets.forSite(id).put(kind.data, req.value);
		await db.forSite(id).audit.write({ action: "secret.set", actor: actor(c), subjectType: "secret", subjectId: kind.data });
		return c.json({ ok: true });
	});

	app.delete("/api/sites/:id/secrets/:kind", async (c) => {
		const id = siteIdParam(c);
		const kind = c.req.param("kind");
		await sites.get(id);
		if (!(await secrets.forSite(id).delete(kind))) throw new NotFoundError("secret");
		await db.forSite(id).audit.write({ action: "secret.deleted", actor: actor(c), subjectType: "secret", subjectId: kind });
		return c.json({ ok: true });
	});

	mountKeywordRoutes(app, { db, sites, clock });
	registerPostRoutes(app, { db, clock, sites, queue });
	registerStoreStatusRoute(app, { sites, secrets, clock });
	registerInternalRoutes(app, { db, internalKey: deps.internalKey });
	registerKnowledgeRoutes(app, { db, clock, sites, secrets, queue, log });
	mountAdminStatic(app);

	return app;
}
export type App = ReturnType<typeof createApp>;
