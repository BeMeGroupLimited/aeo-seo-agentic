import { z } from "zod";

/** Job names from the spec's schedule list. Modules register handlers for these. */
export const JOB_NAMES = [
	"crawl",
	"code-read",
	"research",
	"write",
	"check-and-publish",
	"metrics",
	"linking",
	"refresh",
	"citations",
] as const;
export type JobName = (typeof JOB_NAMES)[number];
/** Job names are lowercase words joined by dashes (never `:`; BullMQ reserves it). */
export const JobNameSchema = z.string().regex(/^[a-z][a-z0-9-]{0,62}$/);

export const RUN_STATUSES = ["queued", "running", "succeeded", "failed", "refused"] as const;
export type RunStatus = (typeof RUN_STATUSES)[number];
export const RUN_TRIGGERS = ["schedule", "operator", "event", "test"] as const;
export type RunTrigger = (typeof RUN_TRIGGERS)[number];

export const RunSchema = z.object({
	id: z.uuid(),
	siteId: z.uuid(),
	job: z.string(),
	status: z.enum(RUN_STATUSES),
	trigger: z.enum(RUN_TRIGGERS),
	idempotencyKey: z.string(),
	attempts: z.int(),
	error: z.string().nullable(),
	/** Error class name, e.g. BudgetExceededError, ModelOutputInvalidError. */
	errorCode: z.string().nullable(),
	inputTokens: z.int(),
	outputTokens: z.int(),
	cacheReadTokens: z.int(),
	cacheWriteTokens: z.int(),
	webSearches: z.int(),
	costUsd: z.number(),
	output: z.unknown().nullable(),
	createdAt: z.iso.datetime(),
	startedAt: z.iso.datetime().nullable(),
	finishedAt: z.iso.datetime().nullable(),
});
export type Run = z.infer<typeof RunSchema>;
