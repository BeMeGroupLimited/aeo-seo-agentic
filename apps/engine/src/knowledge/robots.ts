/**
 * robots.txt (RFC 9309): the group for our token, else `*`; the longest
 * matching Allow/Disallow rule wins, Allow wins a tie; `*` and `$` wildcards.
 */
export interface Robots {
	allowed(pathAndQuery: string): boolean;
	/** Seconds, from Crawl-delay (non-standard but common), capped at 10. */
	crawlDelaySec: number | null;
	sitemaps: string[];
}

interface Rule {
	allow: boolean;
	pattern: string;
	re: RegExp;
}

function toRegExp(pattern: string): RegExp {
	const anchored = pattern.endsWith("$");
	const body = (anchored ? pattern.slice(0, -1) : pattern)
		.split("*")
		.map((s) => s.replace(/[.+?^${}()|[\]\\]/g, "\\$&"))
		.join(".*");
	return new RegExp(`^${body}${anchored ? "$" : ""}`);
}

export const ALLOW_ALL: Robots = { allowed: () => true, crawlDelaySec: null, sitemaps: [] };

export function parseRobots(text: string, token: string): Robots {
	const groups: { agents: string[]; rules: Rule[]; delay: number | null }[] = [];
	const sitemaps: string[] = [];
	let current: (typeof groups)[number] | null = null;
	let lastWasAgent = false;
	for (const raw of text.split(/\r?\n/)) {
		const line = raw.replace(/#.*$/, "").trim();
		const m = /^([A-Za-z-]+)\s*:\s*(.*)$/.exec(line);
		if (!m) continue;
		const key = m[1]!.toLowerCase();
		const value = m[2]!.trim();
		if (key === "sitemap") {
			if (value) sitemaps.push(value);
			continue;
		}
		if (key === "user-agent") {
			if (!lastWasAgent || !current) {
				current = { agents: [], rules: [], delay: null };
				groups.push(current);
			}
			current.agents.push(value.toLowerCase());
			lastWasAgent = true;
			continue;
		}
		lastWasAgent = false;
		if (!current) continue;
		if (key === "allow" || key === "disallow") {
			// An empty Disallow allows everything; it adds no rule.
			if (value) current.rules.push({ allow: key === "allow", pattern: value, re: toRegExp(value) });
		} else if (key === "crawl-delay") {
			const n = Number(value);
			if (Number.isFinite(n) && n >= 0) current.delay = Math.min(n, 10);
		}
	}
	const me = token.toLowerCase();
	const mine = groups.filter((g) => g.agents.some((a) => a !== "*" && me.startsWith(a)));
	const chosen = mine.length ? mine : groups.filter((g) => g.agents.includes("*"));
	const rules = chosen.flatMap((g) => g.rules);
	const delays = chosen.map((g) => g.delay).filter((d): d is number => d !== null);
	return {
		sitemaps,
		crawlDelaySec: delays.length ? Math.max(...delays) : null,
		allowed(pathAndQuery) {
			let best: Rule | null = null;
			for (const r of rules) {
				if (!r.re.test(pathAndQuery)) continue;
				if (!best || r.pattern.length > best.pattern.length || (r.pattern.length === best.pattern.length && r.allow)) best = r;
			}
			return best ? best.allow : true;
		},
	};
}
