/**
 * Publishing module: applies the daily cap and the pause switch, calls the store, writes the audit log.
 *
 * Status: not built yet (M3). Register this module's jobs in `jobs` below;
 * src/modules.ts collects them into the engine's job registry.
 * Planned public interface:
 *   jobs: check-and-publish (after write), unpublish (operator one-click, so the audit row has a run id)
 *   uses ctx.store().upsert / unpublish and ctx.db.posts.transition(id, "published", { runId, actor, patch: { storeId, url, publishedAt } })
 */
import type { JobDefinition } from "../jobs/types.ts";

export const jobs: JobDefinition[] = [];
