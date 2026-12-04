/**
 * The engine's HTTP API (apps/engine/src/http). Response shapes are validated
 * with the @aeo/contracts schemas; writes always send JSON (the API answers 415
 * otherwise, as a CSRF defence).
 */
import {
	ApiErrorSchema,
	AuthConfigResponseSchema,
	JobListResponseSchema,
	KeywordBulkResponseSchema,
	KeywordListResponseSchema,
	KeywordResponseSchema,
	RunListResponseSchema,
	RunResponseSchema,
	SessionResponseSchema,
	SiteListResponseSchema,
	SiteResponseSchema,
	SpendResponseSchema,
	type KeywordEditRequest,
	type KeywordStatus,
	type LoginRequest,
} from "@aeo/contracts";
import type { z } from "zod";

export class ApiRequestError extends Error {
	readonly status: number;
	readonly code: string;
	readonly details: unknown;
	constructor(status: number, code: string, message: string, details?: unknown) {
		super(message);
		this.status = status;
		this.code = code;
		this.details = details;
	}
}

async function request<S extends z.ZodType>(schema: S, path: string, init: { method?: string; body?: unknown } = {}): Promise<z.infer<S>> {
	const method = init.method ?? "GET";
	let res: Response;
	try {
		res = await fetch(path, {
			method,
			credentials: "same-origin",
			headers: method === "GET" ? { accept: "application/json" } : { accept: "application/json", "content-type": "application/json" },
			body: method === "GET" ? undefined : JSON.stringify(init.body ?? {}),
		});
	} catch {
		throw new ApiRequestError(0, "network", "The engine is not answering.");
	}
	const text = await res.text();
	let json: unknown = null;
	try {
		json = text ? JSON.parse(text) : null;
	} catch {
		json = null;
	}
	if (!res.ok) {
		const parsed = ApiErrorSchema.safeParse(json);
		if (parsed.success) throw new ApiRequestError(res.status, parsed.data.error.code, parsed.data.error.message, parsed.data.error.details);
		throw new ApiRequestError(res.status, "http", `The engine answered ${res.status}.`);
	}
	return schema.parse(json);
}

const site = (id: string) => `/api/sites/${encodeURIComponent(id)}`;

export const api = {
	authConfig: () => request(AuthConfigResponseSchema, "/api/auth/config"),
	me: () => request(SessionResponseSchema, "/api/auth/me"),
	login: (body: LoginRequest) => request(SessionResponseSchema, "/api/auth/login", { method: "POST", body }),
	devLogin: () => request(SessionResponseSchema, "/api/auth/dev-login", { method: "POST" }),
	logout: async () => {
		await fetch("/api/auth/logout", { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" }, body: "{}" });
	},

	sites: () => request(SiteListResponseSchema, "/api/sites"),
	pause: (id: string) => request(SiteResponseSchema, `${site(id)}/pause`, { method: "POST" }),
	resume: (id: string) => request(SiteResponseSchema, `${site(id)}/resume`, { method: "POST" }),

	spend: (id: string) => request(SpendResponseSchema, `${site(id)}/spend`),
	runs: (id: string, limit = 6) => request(RunListResponseSchema, `${site(id)}/runs?limit=${limit}`),
	jobs: (id: string) => request(JobListResponseSchema, `${site(id)}/jobs`),
	runJob: (id: string, job: string) => request(RunResponseSchema, `${site(id)}/jobs/${encodeURIComponent(job)}/run`, { method: "POST", body: { input: {} } }),

	keywords: (id: string, status: KeywordStatus, limit = 200) => request(KeywordListResponseSchema, `${site(id)}/keywords?status=${status}&limit=${limit}`),
	approve: (id: string, kw: string) => request(KeywordResponseSchema, `${site(id)}/keywords/${kw}/approve`, { method: "POST" }),
	reject: (id: string, kw: string) => request(KeywordResponseSchema, `${site(id)}/keywords/${kw}/reject`, { method: "POST" }),
	reopen: (id: string, kw: string) => request(KeywordResponseSchema, `${site(id)}/keywords/${kw}/reopen`, { method: "POST" }),
	editKeyword: (id: string, kw: string, body: KeywordEditRequest) => request(KeywordResponseSchema, `${site(id)}/keywords/${kw}`, { method: "PATCH", body }),
	bulk: (id: string, action: "approve" | "reject", ids: string[]) => request(KeywordBulkResponseSchema, `${site(id)}/keywords/bulk`, { method: "POST", body: { action, ids } }),
};
