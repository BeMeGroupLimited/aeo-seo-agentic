import type { Digest, GateName, Site } from "@aeo/contracts";
import { localDate, startOfMonthInZone, zonedParts, type Clock } from "../clock.ts";
import type { SiteScope } from "../db/scoped.ts";
import { latestChecks } from "../checks/index.ts";

/** UTC instant where local day `day` (YYYY-MM-DD) starts in `timeZone`. */
export function startOfLocalDay(day: string, timeZone: string): Date {
	const [y, m, d] = day.split("-").map(Number) as [number, number, number];
	const guess = Date.UTC(y, m - 1, d);
	let t = guess;
	for (let i = 0; i < 2; i++) {
		const p = zonedParts(new Date(t), timeZone);
		const offset = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - t;
		t = guess - offset;
	}
	return new Date(t);
}

export function nextDay(day: string): string {
	const d = new Date(`${day}T12:00:00Z`);
	d.setUTCDate(d.getUTCDate() + 1);
	return d.toISOString().slice(0, 10);
}

/** What went live, what was held, what was unpublished and what it cost on one local day. */
export async function computeDigest(scope: SiteScope, site: Site, clock: Clock, day?: string): Promise<Digest> {
	const tz = site.profile.timeZone;
	const d = day ?? localDate(clock.now(), tz);
	const start = startOfLocalDay(d, tz);
	const end = startOfLocalDay(nextDay(d), tz);
	const inDay = (iso: string) => {
		const t = new Date(iso).getTime();
		return t >= start.getTime() && t < end.getTime();
	};

	const published = (await scope.posts.listPublishedSince(start)).filter((p) => p.publishedAt && inDay(p.publishedAt));

	// Held and unpublished come from audit rows, dated by their run (engine clock, like budgets).
	const runTime = new Map<string, string>();
	const ids = async (action: string) => {
		const out = new Set<string>();
		for (const e of await scope.audit.list({ limit: 200, action })) {
			if (!e.runId || !e.subjectId) continue;
			if (!runTime.has(e.runId)) runTime.set(e.runId, (await scope.runs.get(e.runId)).createdAt);
			if (inDay(runTime.get(e.runId)!)) out.add(e.subjectId);
		}
		return [...out];
	};
	const heldIds = await ids("post.held");
	const unpublishedIds = await ids("post.unpublished");
	const held = [];
	for (const id of heldIds) {
		const post = await scope.posts.get(id);
		const failing = (await latestChecks(scope, id)).filter((c) => !c.pass).map((c) => c.gate as GateName);
		held.push({ postId: id, title: post.title, failingGates: failing });
	}
	const unpublished = [];
	for (const id of unpublishedIds) unpublished.push({ postId: id, title: (await scope.posts.get(id)).title });

	const spendFrom = await scope.runs.spendSince(start);
	const spendAfter = await scope.runs.spendSince(end);
	const month = startOfMonthInZone(clock.now(), tz);
	const mtd = await scope.runs.spendSince(month.start);
	return {
		siteId: site.id,
		day: d,
		timeZone: tz,
		published: published.map((p) => ({ postId: p.id, title: p.title, url: p.url })),
		held,
		unpublished,
		costUsd: (spendFrom.totalMicros - spendAfter.totalMicros) / 1_000_000,
		monthToDateUsd: mtd.totalMicros / 1_000_000,
		monthlyBudgetUsd: site.profile.monthlyBudgetUsd,
		paused: site.profile.paused,
	};
}

export function digestText(site: Site, d: Digest): string {
	const lines = [`*${site.profile.name}* daily digest for ${d.day} (${d.timeZone})`];
	lines.push(`Published: ${d.published.length}${d.published.map((p) => `\n• ${p.title ?? p.postId} ${p.url ?? ""}`).join("")}`);
	lines.push(`Held: ${d.held.length}${d.held.map((p) => `\n• ${p.title ?? p.postId} (failed: ${p.failingGates.join(", ") || "n/a"})`).join("")}`);
	if (d.unpublished.length) lines.push(`Unpublished: ${d.unpublished.length}`);
	lines.push(`Cost today: $${d.costUsd.toFixed(2)} · month to date $${d.monthToDateUsd.toFixed(2)} of $${d.monthlyBudgetUsd.toFixed(2)}${d.paused ? " · site is PAUSED" : ""}`);
	return lines.join("\n");
}
