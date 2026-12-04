import type { JobName, RunTrigger, Site } from "@aeo/contracts";
import type { z } from "zod";
import type { Clock } from "../clock.ts";
import type { SiteScope } from "../db/scoped.ts";
import type { ModelCall, ModelResult } from "../model/router.ts";
import type { SiteSecrets } from "../secrets/index.ts";
import type { ContentStore } from "../stores/content-store.ts";

type Output<S> = S extends z.ZodType ? z.infer<S> : undefined;

/** Everything a job handler may touch, already scoped to one site and one run. */
export interface JobContext<I = unknown> {
	site: Site;
	runId: string;
	input: I;
	trigger: RunTrigger;
	/** `job:<name>`; use as the audit actor. */
	actor: string;
	/** Site-scoped data access. */
	db: SiteScope;
	/** Model router bound to this site and run (budget guard, cost, schema retry). */
	model: { call<S extends z.ZodType | undefined = undefined>(req: Omit<ModelCall<S>, "siteId" | "runId">): Promise<ModelResult<Output<S>>> };
	/** The site's content store (resolved on first use). */
	store(): ContentStore;
	/** For adapters only; never put revealed values in prompts. */
	secrets: SiteSecrets;
	clock: Clock;
	/** Queue a follow-up job for this site (e.g. write → check-and-publish). It is queued only if this run succeeds. */
	enqueue(job: { name: string; input?: Record<string, unknown>; idempotencyKey: string }): Promise<void>;
	log(message: string, data?: Record<string, unknown>): void;
}

/**
 * A named job. Register it in its module's `jobs` array (src/<module>/index.ts).
 * Handlers must be idempotent for their own effects: the runner never re-runs
 * a succeeded run with the same key, but a failed run is retried from the start.
 */
export interface JobDefinition<S extends z.ZodType = z.ZodType> {
	name: JobName | (string & {});
	description: string;
	input: S;
	/** Cron pattern in the site's time zone (at most daily), or null for on-demand/event jobs. */
	schedule: string | null;
	handler(ctx: JobContext<z.infer<S>>): Promise<unknown>;
}

/** Helper that keeps the input type flowing into the handler. */
export function defineJob<S extends z.ZodType>(def: JobDefinition<S>): JobDefinition<S> {
	return def;
}
