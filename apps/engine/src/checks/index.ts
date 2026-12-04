/**
 * Checks module: the five gates (facts, rules, original, structure, review). Each returns pass/fail with machine-readable reasons; a fail moves the post to held.
 *
 * Status: not built yet (M3). Register this module's jobs in `jobs` below;
 * src/modules.ts collects them into the engine's job registry.
 * Planned public interface:
 *   runGates(ctx, post) → { pass, results: { gate, pass, reasons }[] }, recorded with ctx.db.checks.record
 */
import type { JobDefinition } from "../jobs/types.ts";

export const jobs: JobDefinition[] = [];
