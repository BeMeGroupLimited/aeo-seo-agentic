import type { JobName, Site } from "@aeo/contracts";
import type { JobDefinition } from "./types.ts";

/**
 * Spec schedule list (site time zone). Jobs use these when they register.
 * `code-read` runs on push to the main branch and `check-and-publish` runs
 * after `write`, so neither has a cron pattern.
 */
export const DEFAULT_SCHEDULES: Readonly<Record<JobName, string | null>> = {
	crawl: "0 3 * * 1", // weekly, Monday 03:00
	"code-read": null,
	research: "0 6 * * 1", // Monday 06:00
	write: "0 7 * * *", // daily 07:00
	"check-and-publish": null,
	metrics: "0 5 * * *", // daily 05:00
	linking: "0 1 * * *", // nightly 01:00
	refresh: "0 6 * * 4", // Thursday 06:00
	citations: "0 6 * * 0", // Sunday 06:00
};

export interface ScheduleEntry {
	/** BullMQ job scheduler id: `<siteId>-<job>` (no `:`). */
	schedulerId: string;
	siteId: string;
	job: string;
	pattern: string;
	timeZone: string;
}

/** Which job schedulers a site should have. Paused sites have none; operators can still run jobs now. */
export function planSchedules(site: Site, jobs: readonly JobDefinition[]): { keep: ScheduleEntry[]; remove: string[] } {
	const keep: ScheduleEntry[] = [];
	const remove: string[] = [];
	for (const def of jobs) {
		const schedulerId = `${site.id}-${def.name}`;
		if (def.schedule && !site.profile.paused) {
			keep.push({ schedulerId, siteId: site.id, job: def.name, pattern: def.schedule, timeZone: site.profile.timeZone });
		} else {
			remove.push(schedulerId);
		}
	}
	return { keep, remove };
}
