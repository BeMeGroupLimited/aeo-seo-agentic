/**
 * Approval module: the operator flow for keyword candidates (approve, reject,
 * edit, in bulk) and the backlog the daily writer consumes.
 *
 * Public interface (all take the site-scoped data handle, e.g. `ctx.db`):
 *   listKeywords(scope, query)             ranked list plus counts per status
 *   approve / reject / reopen / edit(scope, id, …)  one request each, returns the updated keyword
 *   bulk(scope, { action, ids }, …)        approve or reject many; failures are listed, not thrown
 *   backlog(scope)                         approved keywords in the order the writer takes them
 *   nextFromBacklog(scope, { takenBy })    the writer's pick; marks it `used`, idempotent per `takenBy`
 *   releaseToBacklog(scope, id)            give a taken keyword back if the writer failed
 * Every change writes an audit row. HTTP routes are in src/http/keywords.ts.
 */
import type { Keyword, KeywordBulkRequest, KeywordBulkResponse, KeywordCounts, KeywordEditRequest, KeywordStatus } from "@aeo/contracts";
import type { SiteScope } from "../db/scoped.ts";
import { EngineError } from "../errors.ts";
import type { JobDefinition } from "../jobs/types.ts";

export { describeNotify, notifyBatchReady, SLACK_WEBHOOK_SECRET, type NotifyResult } from "./notify.ts";

export const jobs: JobDefinition[] = [];

interface Who {
	/** `operator:<email>` or `job:<name>`. */
	actor: string;
	now?: Date;
	runId?: string | null;
}

const when = (w: Who) => w.now ?? new Date();

export async function listKeywords(
	scope: SiteScope,
	q: { status?: KeywordStatus; runId?: string; limit?: number; offset?: number } = {},
): Promise<{ keywords: Keyword[]; counts: KeywordCounts }> {
	const [keywords, counts] = await Promise.all([scope.keywords.list(q), scope.keywords.counts()]);
	return { keywords, counts };
}

export const getKeyword = (scope: SiteScope, id: string) => scope.keywords.get(id);

async function audited<T extends Keyword>(scope: SiteScope, w: Who, action: string, k: T, detail: Record<string, unknown> = {}): Promise<T> {
	await scope.audit.write({ action, actor: w.actor, runId: w.runId ?? null, subjectType: "keyword", subjectId: k.id, detail: { question: k.question, status: k.status, ...detail } });
	return k;
}

export async function approve(scope: SiteScope, id: string, w: Who): Promise<Keyword> {
	const before = await scope.keywords.get(id);
	const k = await scope.keywords.approve(id, when(w));
	// Approving an approved keyword is a no-op; only a real change is audited.
	return before.status === "approved" ? k : audited(scope, w, "keyword.approved", k, { from: before.status });
}

export async function reject(scope: SiteScope, id: string, w: Who): Promise<Keyword> {
	const before = await scope.keywords.get(id);
	const k = await scope.keywords.reject(id, when(w));
	return before.status === "rejected" ? k : audited(scope, w, "keyword.rejected", k, { from: before.status });
}

/** Undo a decision: approved or rejected → new, back in the review list. */
export async function reopen(scope: SiteScope, id: string, w: Who): Promise<Keyword> {
	const before = await scope.keywords.get(id);
	const k = await scope.keywords.reopen(id, when(w));
	return before.status === "new" ? k : audited(scope, w, "keyword.reopened", k, { from: before.status });
}

export async function edit(scope: SiteScope, id: string, patch: KeywordEditRequest, w: Who): Promise<Keyword> {
	const k = await scope.keywords.edit(id, patch, when(w));
	return audited(scope, w, "keyword.edited", k, { fields: Object.keys(patch) });
}

export async function bulk(scope: SiteScope, req: KeywordBulkRequest, w: Who): Promise<KeywordBulkResponse> {
	const ids = [...new Set(req.ids)];
	// One approval time for the whole batch, so the writer takes the batch's best score first.
	const at = when(w);
	const keywords: Keyword[] = [];
	const failed: KeywordBulkResponse["failed"] = [];
	for (const id of ids) {
		try {
			keywords.push(req.action === "approve" ? await approve(scope, id, { ...w, now: at }) : await reject(scope, id, { ...w, now: at }));
		} catch (e) {
			if (!(e instanceof EngineError)) throw e;
			failed.push({ id, code: e.code, message: e.message });
		}
	}
	return { keywords, failed };
}

export const backlog = (scope: SiteScope) => scope.keywords.backlog();

/**
 * The writer's pick: the first approved keyword (approval time, then score).
 * Marks it `used` so nobody else takes it. Call it again with the same
 * `takenBy` (the write run's idempotency key) and you get the same keyword
 * back; a new key gets the next one. Null when the backlog is empty.
 */
export async function nextFromBacklog(scope: SiteScope, opts: { takenBy: string; actor?: string; runId?: string | null; now?: Date }): Promise<Keyword | null> {
	const taken = await scope.keywords.takeNext(opts.takenBy, opts.now ?? new Date());
	if (!taken) return null;
	// A repeated key returns the earlier pick; audit only the first time.
	if (taken.fresh) await audited(scope, { actor: opts.actor ?? "system", runId: opts.runId }, "keyword.taken", taken.keyword, { takenBy: opts.takenBy });
	return taken.keyword;
}

export async function releaseToBacklog(scope: SiteScope, id: string, w: Who): Promise<Keyword> {
	const k = await scope.keywords.release(id, when(w));
	return audited(scope, w, "keyword.released", k);
}
