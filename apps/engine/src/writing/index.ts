/**
 * Writing module: the briefer and the writer. Produces a validated draft
 * (DraftSchema in @aeo/contracts) as structured blocks, never HTML.
 *
 * Public interface:
 *   jobs: write (daily) → approved → briefed → drafted, then queues check-and-publish
 *   createWritingJobs(ports) to build the jobs with other Evidence/Backlog/Similarity ports
 *   ports: Evidence, Backlog, Similarity (+ simple defaults in ports.ts)
 */
import type { JobDefinition } from "../jobs/types.ts";
import { defaultContentPorts, type ContentPorts } from "./ports.ts";
import { createWriteJob } from "./write.ts";

export { briefOf, classifyLink, draftOf, draftText, wordCount, type PostContent } from "./content.ts";
export * from "./ports.ts";
export { CHECK_AND_PUBLISH_JOB, sanitizeLinks, WRITE_JOB } from "./write.ts";

export function createWritingJobs(ports: ContentPorts = defaultContentPorts): JobDefinition[] {
	return [createWriteJob(ports) as JobDefinition];
}

export const jobs: JobDefinition[] = createWritingJobs();
