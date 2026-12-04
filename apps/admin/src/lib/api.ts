/**
 * The engine's HTTP API (apps/engine/src/http). Response shapes are validated
 * with the @aeo/contracts schemas; writes always send JSON (the API answers 415
 * otherwise, as a CSRF defence).
 */
import {
	ApiErrorSchema,
	AuditListResponseSchema,
	BrandPackApproveResponseSchema,
	BrandPackResponseSchema,
	ChunkListResponseSchema,
	ChunkResponseSchema,
	DigestResponseSchema,
	KnowledgeStatusResponseSchema,
	PostDetailResponseSchema,
	PostListResponseSchema,
	RepoConnectResponseSchema,
	SecretListResponseSchema,
	StoreStatusResponseSchema,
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
	type BrandPackContent,
	type HeldEditRequest,
	type KeywordEditRequest,
	type KnowledgeSource,
	type NoteCreateRequest,
	type RepoConnectRequest,
	type SiteCreateRequest,
	type SiteProfilePatch,
	type KeywordStatus,
	type LoginRequest,
} from "@aeo/contracts";
import { z } from "zod";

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

const OkSchema = z.object({ ok: z.boolean() });

async function request<S extends z.ZodType>(schema: S, path: string, init: { method?: string; body?: unknown; keepalive?: boolean } = {}): Promise<z.infer<S>> {
	const method = init.method ?? "GET";
	let res: Response;
	try {
		res = await fetch(path, {
			method,
			credentials: "same-origin",
			headers: method === "GET" ? { accept: "application/json" } : { accept: "application/json", "content-type": "application/json" },
			body: method === "GET" ? undefined : JSON.stringify(init.body ?? {}),
			keepalive: init.keepalive,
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

	createSite: (body: SiteCreateRequest) => request(SiteResponseSchema, "/api/sites", { method: "POST", body }),
	updateSite: (id: string, profile: SiteProfilePatch) => request(SiteResponseSchema, site(id), { method: "PATCH", body: { profile } }),
	storeStatus: (id: string) => request(StoreStatusResponseSchema, `${site(id)}/store/status`),
	digest: (id: string) => request(DigestResponseSchema, `${site(id)}/digest`),
	run: (id: string, runId: string) => request(RunResponseSchema, `${site(id)}/runs/${runId}`),
	runsPage: (id: string, opts: { limit?: number; job?: string; before?: string } = {}) => {
		const q = new URLSearchParams({ limit: String(opts.limit ?? 50) });
		if (opts.job) q.set("job", opts.job);
		if (opts.before) q.set("before", opts.before);
		return request(RunListResponseSchema, `${site(id)}/runs?${q}`);
	},
	audit: (id: string, opts: { limit?: number; before?: string } = {}) => {
		const q = new URLSearchParams({ limit: String(opts.limit ?? 50) });
		if (opts.before) q.set("before", opts.before);
		return request(AuditListResponseSchema, `${site(id)}/audit?${q}`);
	},

	posts: (id: string, limit = 200) => request(PostListResponseSchema, `${site(id)}/posts?limit=${limit}`),
	post: (id: string, postId: string) => request(PostDetailResponseSchema, `${site(id)}/posts/${postId}`),
	saveDraft: (id: string, postId: string, body: HeldEditRequest) => request(PostDetailResponseSchema, `${site(id)}/posts/${postId}/draft`, { method: "PUT", body }),
	release: (id: string, postId: string) => request(RunResponseSchema, `${site(id)}/posts/${postId}/release`, { method: "POST" }),
	drop: (id: string, postId: string, keepalive = false) => request(PostDetailResponseSchema, `${site(id)}/posts/${postId}/drop`, { method: "POST", keepalive }),
	unpublish: (id: string, postId: string) => request(RunResponseSchema, `${site(id)}/posts/${postId}/unpublish`, { method: "POST" }),

	chunks: (id: string, opts: { source?: KnowledgeSource; q?: string; limit?: number; offset?: number }) => {
		const q = new URLSearchParams({ limit: String(opts.limit ?? 50), offset: String(opts.offset ?? 0) });
		if (opts.source) q.set("source", opts.source);
		if (opts.q) q.set("q", opts.q);
		return request(ChunkListResponseSchema, `${site(id)}/knowledge/chunks?${q}`);
	},
	addNote: (id: string, body: NoteCreateRequest) => request(ChunkResponseSchema, `${site(id)}/knowledge/notes`, { method: "POST", body }),
	editNote: (id: string, chunkId: string, body: Partial<NoteCreateRequest>) => request(ChunkResponseSchema, `${site(id)}/knowledge/notes/${chunkId}`, { method: "PATCH", body }),
	deleteNote: (id: string, chunkId: string, keepalive = false) => request(OkSchema, `${site(id)}/knowledge/notes/${chunkId}`, { method: "DELETE", keepalive }),
	knowledgeStatus: (id: string) => request(KnowledgeStatusResponseSchema, `${site(id)}/knowledge/status`),
	brandPack: (id: string) => request(BrandPackResponseSchema, `${site(id)}/knowledge/brand-pack`),
	saveBrandPack: (id: string, content: BrandPackContent) => request(BrandPackResponseSchema, `${site(id)}/knowledge/brand-pack`, { method: "PUT", body: { content } }),
	approveBrandPack: (id: string) => request(BrandPackApproveResponseSchema, `${site(id)}/knowledge/brand-pack/approve`, { method: "POST" }),
	connectRepo: (id: string, body: RepoConnectRequest) => request(RepoConnectResponseSchema, `${site(id)}/knowledge/repo`, { method: "PUT", body }),

	secrets: (id: string) => request(SecretListResponseSchema, `${site(id)}/secrets`),
	putSecret: (id: string, kind: string, value: string) => request(OkSchema, `${site(id)}/secrets/${encodeURIComponent(kind)}`, { method: "PUT", body: { value } }),
	deleteSecret: (id: string, kind: string) => request(OkSchema, `${site(id)}/secrets/${encodeURIComponent(kind)}`, { method: "DELETE" }),
};
