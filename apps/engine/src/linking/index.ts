/**
 * Linking module: nightly internal-link maintenance from older posts to new ones.
 *
 * Status: not built yet (M3/M4). Register this module's jobs in `jobs` below;
 * src/modules.ts collects them into the engine's job registry.
 * Planned public interface:
 *   jobs: linking (nightly, DEFAULT_SCHEDULES.linking)
 */
import type { JobDefinition } from "../jobs/types.ts";

export const jobs: JobDefinition[] = [];
