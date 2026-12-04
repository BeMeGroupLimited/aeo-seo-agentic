/**
 * Knowledge module: ingests crawl, code and operator notes into knowledge chunks, embeds them and retrieves by query with the trust order human > code > crawl > agent. Agent learnings are stored with evidential=false and are never evidence for claims. The code reader strips secret-like content before anything reaches a model.
 *
 * Status: not built yet (M1, knowledge agent). Register this module's jobs in `jobs` below;
 * src/modules.ts collects them into the engine's job registry.
 * Planned public interface:
 *   jobs: crawl (weekly, DEFAULT_SCHEDULES.crawl), code-read (on push to main; webhook verified with verifyHmacSignature)
 *   retrieve(scope, query, opts) → chunks ranked with the trust order
 *   data: ctx.db.kbChunks (extend src/db/repos/knowledge.ts; add the embedding column in a new migration)
 */
import type { JobDefinition } from "../jobs/types.ts";

export const jobs: JobDefinition[] = [];
