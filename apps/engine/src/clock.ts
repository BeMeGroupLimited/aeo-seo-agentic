/** Time port. Production uses the system clock; tests use a manual clock. */
export interface Clock {
	now(): Date;
}

export const systemClock: Clock = { now: () => new Date() };

/** Wall-clock parts of `at` in an IANA time zone. */
export function zonedParts(at: Date, timeZone: string) {
	const fmt = new Intl.DateTimeFormat("en-CA", {
		timeZone,
		year: "numeric",
		month: "2-digit",
		day: "2-digit",
		hour: "2-digit",
		minute: "2-digit",
		second: "2-digit",
		hourCycle: "h23",
	});
	const parts = Object.fromEntries(fmt.formatToParts(at).map((p) => [p.type, p.value]));
	return {
		year: Number(parts.year),
		month: Number(parts.month),
		day: Number(parts.day),
		hour: Number(parts.hour),
		minute: Number(parts.minute),
		second: Number(parts.second),
	};
}

/** The UTC instant of a wall-clock time in a time zone (handles DST by one correction pass). */
function zonedTimeToUtc(y: number, m: number, d: number, timeZone: string): Date {
	const guess = Date.UTC(y, m - 1, d);
	const p = zonedParts(new Date(guess), timeZone);
	const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
	const offset = asUtc - guess;
	const first = guess - offset;
	const p2 = zonedParts(new Date(first), timeZone);
	const offset2 = Date.UTC(p2.year, p2.month - 1, p2.day, p2.hour, p2.minute, p2.second) - first;
	return new Date(guess - offset2);
}

/** Start of the budget month containing `at`, in the site's time zone. */
export function startOfMonthInZone(at: Date, timeZone: string): { start: Date; month: string } {
	const p = zonedParts(at, timeZone);
	return { start: zonedTimeToUtc(p.year, p.month, 1, timeZone), month: `${p.year}-${String(p.month).padStart(2, "0")}` };
}

/** Local calendar date `YYYY-MM-DD` of `at` in a time zone. */
export function localDate(at: Date, timeZone: string): string {
	const p = zonedParts(at, timeZone);
	return `${p.year}-${String(p.month).padStart(2, "0")}-${String(p.day).padStart(2, "0")}`;
}

/** A clock that only moves when told to (tests). */
export function createManualClock(start: Date | string = "2026-12-01T00:00:00Z") {
	let now = new Date(start);
	return {
		now: () => new Date(now),
		set(at: Date | string) {
			now = new Date(at);
		},
		advance(ms: number) {
			now = new Date(now.getTime() + ms);
		},
	};
}
export type ManualClock = ReturnType<typeof createManualClock>;
