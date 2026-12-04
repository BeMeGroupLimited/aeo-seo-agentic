/**
 * Research module: ranked keyword candidates from SERP data, Search Console, People Also Ask, Reddit and the AI-gap score. Rejected keywords are remembered.
 *
 * Status: not built yet (M2, research agent). Register this module's jobs in `jobs` below;
 * src/modules.ts collects them into the engine's job registry.
 * Planned public interface:
 *   jobs: research (Monday, DEFAULT_SCHEDULES.research); web search via ctx.model.call({ tools: [{ type: "web_search_20260209", name: "web_search" }] })
 *   data: ctx.db.keywords
 */
import type { JobDefinition } from "../jobs/types.ts";

export const jobs: JobDefinition[] = [];
