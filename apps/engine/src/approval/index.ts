/**
 * Approval module: the operator flow for keyword candidates (approve, reject, edit) and the backlog the daily writer consumes.
 *
 * Status: not built yet (M2). Register this module's jobs in `jobs` below;
 * src/modules.ts collects them into the engine's job registry.
 * Planned public interface:
 *   approve(scope, keywordId, actor) → creates an approved post (ctx.db.posts.create({ state: "approved" }))
 *   reject(scope, keywordId, actor); backlog(scope)
 */
import type { JobDefinition } from "../jobs/types.ts";

export const jobs: JobDefinition[] = [];
