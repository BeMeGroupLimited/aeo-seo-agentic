/**
 * Feedback module: the weekly refresh, merge and noindex decisions, with undo for destructive ones.
 *
 * Status: not built yet (M4, out of MVP scope). Register this module's jobs in `jobs` below;
 * src/modules.ts collects them into the engine's job registry.
 * Planned public interface:
 *   jobs: refresh (Thursday, DEFAULT_SCHEDULES.refresh)
 */
import type { JobDefinition } from "../jobs/types.ts";

export const jobs: JobDefinition[] = [];
