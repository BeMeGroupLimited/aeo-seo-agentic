/**
 * Writing module: the briefer and the writer. Produces a validated draft (DraftSchema in @aeo/contracts) as structured blocks, never HTML.
 *
 * Status: not built yet (M3, writing agent). Register this module's jobs in `jobs` below;
 * src/modules.ts collects them into the engine's job registry.
 * Planned public interface:
 *   jobs: write (daily, DEFAULT_SCHEDULES.write) → approved → briefed → drafted, then ctx.enqueue({ name: "check-and-publish", ... })
 */
import type { JobDefinition } from "../jobs/types.ts";

export const jobs: JobDefinition[] = [];
