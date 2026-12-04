/**
 * Measurement module: Search Console and GA4 pulls and the AI citation tracker.
 *
 * Status: not built yet (M4, out of MVP scope). Register this module's jobs in `jobs` below;
 * src/modules.ts collects them into the engine's job registry.
 * Planned public interface:
 *   jobs: metrics (daily), citations (Sunday); data: ctx.db.metrics, ctx.db.citations
 */
import type { JobDefinition } from "../jobs/types.ts";

export const jobs: JobDefinition[] = [];
