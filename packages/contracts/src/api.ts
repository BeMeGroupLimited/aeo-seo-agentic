import { z } from "zod";
import { RunSchema } from "./jobs.ts";
import { SiteProfilePatchSchema, SiteProfileSchema, SiteSchema, SiteSlugSchema } from "./site-profile.ts";

/**
 * HTTP API v1 shapes for the admin UI. All bodies are JSON. Mutating requests
 * (POST, PUT, PATCH, DELETE) must send `Content-Type: application/json`, even
 * with an empty `{}` body; the API answers 415 otherwise (CSRF defence).
 * Auth is a session cookie set by `/api/auth/login`.
 */

export const ApiErrorSchema = z.object({
	error: z.object({
		/** Stable machine code: bad_request, unauthorized, forbidden, not_found, conflict, rate_limited, unsupported_media_type, internal. */
		code: z.string(),
		message: z.string(),
		details: z.unknown().optional(),
	}),
});
export type ApiError = z.infer<typeof ApiErrorSchema>;

// --- health

export const HealthResponseSchema = z.object({ ok: z.boolean(), db: z.enum(["up", "down"]) });

// --- auth

export const LoginRequestSchema = z.object({
	email: z.email().trim().toLowerCase(),
	code: z.string().regex(/^\d{6}$/),
});
export type LoginRequest = z.infer<typeof LoginRequestSchema>;

export const OperatorSchema = z.object({ id: z.uuid(), email: z.string() });
export type Operator = z.infer<typeof OperatorSchema>;

export const SessionResponseSchema = z.object({ operator: OperatorSchema });
export type SessionResponse = z.infer<typeof SessionResponseSchema>;

export const AuthConfigResponseSchema = z.object({
	/** True only for a local API bound to 127.0.0.1 outside production with ADMIN_DEV_LOGIN=1. */
	devLogin: z.boolean(),
});
export type AuthConfigResponse = z.infer<typeof AuthConfigResponseSchema>;

// --- sites

export const SiteCreateRequestSchema = z.object({
	slug: SiteSlugSchema.optional(),
	profile: SiteProfileSchema,
	/** Start learning the site right away: crawl, then code-read (if a repo is connected), then the brand pack draft. */
	onboard: z.boolean().default(false),
});
export type SiteCreateRequest = z.input<typeof SiteCreateRequestSchema>;

/** Partial update; see SiteProfilePatchSchema for the merge rule. */
export const SiteUpdateRequestSchema = z.object({ profile: SiteProfilePatchSchema });
export type SiteUpdateRequest = z.input<typeof SiteUpdateRequestSchema>;

export const SiteResponseSchema = z.object({ site: SiteSchema });
export type SiteResponse = z.infer<typeof SiteResponseSchema>;
export const SiteListResponseSchema = z.object({ sites: z.array(SiteSchema) });
export type SiteListResponse = z.infer<typeof SiteListResponseSchema>;

// --- runs and jobs

export const RunListQuerySchema = z.object({
	limit: z.coerce.number().int().min(1).max(200).default(50),
	job: z.string().optional(),
	/** Return runs created before this ISO time (pagination cursor). */
	before: z.iso.datetime().optional(),
});
export const RunListResponseSchema = z.object({ runs: z.array(RunSchema) });
export type RunListResponse = z.infer<typeof RunListResponseSchema>;

export const RunNowRequestSchema = z.object({
	input: z.record(z.string(), z.unknown()).default({}),
	/** Optional; repeat a key to make the request idempotent. */
	idempotencyKey: z.string().regex(/^[A-Za-z0-9_.-]{1,120}$/).optional(),
});
export type RunNowRequest = z.input<typeof RunNowRequestSchema>;
export const RunResponseSchema = z.object({ run: RunSchema });
export type RunResponse = z.infer<typeof RunResponseSchema>;

export const JobInfoSchema = z.object({
	name: z.string(),
	/** Cron pattern in the site's time zone, or null when the job only runs on demand or on events. */
	schedule: z.string().nullable(),
	description: z.string(),
});
export const JobListResponseSchema = z.object({ jobs: z.array(JobInfoSchema) });
export type JobListResponse = z.infer<typeof JobListResponseSchema>;

// --- audit

export const AuditEntrySchema = z.object({
	id: z.uuid(),
	siteId: z.uuid(),
	action: z.string(),
	actor: z.string(),
	runId: z.uuid().nullable(),
	subjectType: z.string().nullable(),
	subjectId: z.string().nullable(),
	detail: z.unknown(),
	createdAt: z.iso.datetime(),
});
export type AuditEntry = z.infer<typeof AuditEntrySchema>;
export const AuditListQuerySchema = z.object({
	limit: z.coerce.number().int().min(1).max(200).default(50),
	before: z.iso.datetime().optional(),
});
export const AuditListResponseSchema = z.object({ entries: z.array(AuditEntrySchema) });
export type AuditListResponse = z.infer<typeof AuditListResponseSchema>;

// --- spend

export const SpendResponseSchema = z.object({
	/** Budget month in the site's time zone, `YYYY-MM`. */
	month: z.string(),
	timeZone: z.string(),
	monthToDateUsd: z.number(),
	monthlyBudgetUsd: z.number(),
	remainingUsd: z.number(),
	budgetReached: z.boolean(),
	byJob: z.array(z.object({ job: z.string(), runs: z.int(), costUsd: z.number() })),
	alerts: z.array(
		z.object({ id: z.uuid(), kind: z.string(), message: z.string(), runId: z.uuid().nullable(), createdAt: z.iso.datetime() }),
	),
});
export type SpendResponse = z.infer<typeof SpendResponseSchema>;

// --- secrets (write-only values)

export const SecretKindSchema = z.string().regex(/^[a-z][a-z0-9_-]{0,62}$/);
export const SecretPutRequestSchema = z.object({ value: z.string().min(1).max(16_384) });
export const SecretListResponseSchema = z.object({
	secrets: z.array(z.object({ kind: z.string(), keyVersion: z.int(), updatedAt: z.iso.datetime() })),
});
export type SecretListResponse = z.infer<typeof SecretListResponseSchema>;
