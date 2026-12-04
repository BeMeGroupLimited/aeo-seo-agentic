import type { Site } from "@aeo/contracts";
import { AsyncLocalStorage } from "node:async_hooks";
import type { FollowUp } from "./runner.ts";

/** Queue port: BullMQ in production, inline in tests. */
export interface JobQueue {
	/** Queue a run. A run already queued with the same site, job and key is not queued twice. */
	enqueue(job: FollowUp): Promise<void>;
	/** Make the site's job schedulers match its profile (none while paused). */
	syncSchedules(site: Site): Promise<void>;
	close(): Promise<void>;
}

/**
 * Runs jobs in-process, one at a time, in the order queued (tests, and the
 * API without Redis). A caller outside the queue waits until the queue is
 * empty, so follow-up jobs have finished too. A job running on the queue
 * that queues more work does not wait (that would deadlock); the work runs
 * after it.
 */
export function createInlineQueue(run: (job: FollowUp) => Promise<unknown>) {
	const insideQueue = new AsyncLocalStorage<true>();
	let chain: Promise<unknown> = Promise.resolve();
	let pending = 0;
	const scheduled = new Map<string, Site>();

	async function idle() {
		while (pending > 0) await chain;
	}

	const queue: JobQueue & { idle(): Promise<void>; scheduledSites(): Site[] } = {
		async enqueue(job) {
			pending++;
			chain = chain
				.then(() => insideQueue.run(true, () => run(job)))
				.catch(() => {})
				.finally(() => pending--);
			if (!insideQueue.getStore()) await idle();
		},
		async syncSchedules(site) {
			scheduled.set(site.id, site);
		},
		close: idle,
		idle,
		scheduledSites: () => [...scheduled.values()],
	};
	return queue;
}
