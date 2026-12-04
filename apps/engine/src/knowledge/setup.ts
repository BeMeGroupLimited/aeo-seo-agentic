import type { SetupBlocker, Site } from "@aeo/contracts";
import { z } from "zod";
import type { Database } from "../db/scoped.ts";
import { EngineError } from "../errors.ts";
import type { JobQueue } from "../jobs/queue.ts";
import { defineJob } from "../jobs/types.ts";
import { embedPending } from "./retrieve.ts";

/** Story 6: a site with a repository cannot be resumed before its code has been read once. */
export class SetupIncompleteError extends EngineError {
	constructor(blockers: SetupBlocker[]) {
		const why = blockers.includes("repo_not_connected") ? "connect the site's repository" : "run code-read successfully once";
		super("setup_incomplete", `the site cannot be resumed yet: ${why} first`, { httpStatus: 409, details: { blockers } });
	}
}

export async function setupBlockers(db: Database, site: Site): Promise<SetupBlocker[]> {
	const repo = site.profile.repo;
	if (repo.provider === "none") return [];
	if (!repo.connected) return ["repo_not_connected", "code_read_pending"];
	const runs = await db.forSite(site.id).runs.list({ job: "code-read", limit: 200 });
	return runs.some((r) => r.status === "succeeded") ? [] : ["code_read_pending"];
}

/** Throws SetupIncompleteError (409 setup_incomplete) when the site may not be resumed. */
export async function assertSetupComplete(db: Database, site: Site): Promise<void> {
	const blockers = await setupBlockers(db, site);
	if (blockers.length) throw new SetupIncompleteError(blockers);
}

/** Queue the onboarding chain: crawl → code-read (when a repo is connected) → brand-pack. */
export async function enqueueOnboarding(queue: JobQueue, site: Site, idempotencyKey: string): Promise<string[]> {
	const chain = ["crawl", ...(site.profile.repo.provider !== "none" && site.profile.repo.connected ? ["code-read"] : []), "brand-pack"];
	await queue.enqueue({ siteId: site.id, job: "crawl", input: { followWith: chain.slice(1) }, idempotencyKey, trigger: "operator" });
	return chain;
}

/** Embeds chunks written outside the worker (notes, approved brand pack). */
export const embedJob = defineJob({
	name: "knowledge-embed",
	description: "Embed knowledge chunks that have no embedding yet (notes, brand pack, model change)",
	input: z.object({}),
	schedule: null,
	handler: async (ctx) => ({ embedded: await embedPending(ctx.db) }),
});
