/** Display formatting: words for codes, numbers through Intl. */
import type { KeywordIntent, KeywordTemplate, Run } from "@aeo/contracts";

const locale = typeof navigator === "undefined" ? "en" : navigator.language || "en";

const usd = new Intl.NumberFormat(locale, { style: "currency", currency: "USD", minimumFractionDigits: 2, maximumFractionDigits: 2 });
const usdWhole = new Intl.NumberFormat(locale, { style: "currency", currency: "USD", maximumFractionDigits: 0 });
const relative = new Intl.RelativeTimeFormat(locale, { numeric: "auto" });
const dateShort = new Intl.DateTimeFormat(locale, { month: "short", day: "numeric" });
const dateTime = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" });

export const money = (n: number) => usd.format(n);
export const moneyWhole = (n: number) => usdWhole.format(n);
export const fullDate = (iso: string) => dateTime.format(new Date(iso));

/** "2 min ago", "yesterday", then a short date past a week. */
export function ago(iso: string, now = Date.now()): string {
	const s = Math.round((new Date(iso).getTime() - now) / 1000);
	const abs = Math.abs(s);
	if (abs < 45) return "just now";
	if (abs < 3600) return relative.format(Math.round(s / 60), "minute");
	if (abs < 86400) return relative.format(Math.round(s / 3600), "hour");
	if (abs < 7 * 86400) return relative.format(Math.round(s / 86400), "day");
	return dateShort.format(new Date(iso));
}

/** 0-1 score as a whole number out of 100. */
export const score100 = (v: number | null) => (v === null ? null : Math.round(v * 100));

const JOB_LABELS: Record<string, string> = {
	crawl: "Crawl",
	"code-read": "Code read",
	research: "Research",
	write: "Write",
	"check-and-publish": "Check and publish",
	metrics: "Metrics",
	linking: "Linking",
	refresh: "Refresh",
	citations: "Citations",
	"brand-pack": "Brand pack",
	release: "Release",
	unpublish: "Unpublish",
	"knowledge-embed": "Embed knowledge",
	digest: "Daily summary",
};
export const jobLabel = (name: string) => JOB_LABELS[name] ?? name.charAt(0).toUpperCase() + name.slice(1).replaceAll("-", " ");

export const TEMPLATE_LABELS: Record<KeywordTemplate, string> = {
	answer: "Answer",
	compare: "Compare",
	howto: "How-to",
	glossary: "Glossary",
	best: "Best of",
	stats: "Stats",
};
export const INTENT_LABELS: Record<KeywordIntent, string> = {
	informational: "Informational",
	commercial: "Commercial",
	transactional: "Transactional",
	navigational: "Navigational",
};

export type Tone = "success" | "danger" | "warning" | "neutral";
export function runStatus(run: Pick<Run, "status">): { word: string; tone: Tone } {
	switch (run.status) {
		case "succeeded":
			return { word: "Succeeded", tone: "success" };
		case "failed":
			return { word: "Failed", tone: "danger" };
		case "refused":
			return { word: "Refused", tone: "warning" };
		case "running":
			return { word: "Running", tone: "neutral" };
		default:
			return { word: "Queued", tone: "neutral" };
	}
}

/** Month name of a `YYYY-MM` budget month. */
export function monthName(month: string): string {
	const [y, m] = month.split("-").map(Number);
	return new Intl.DateTimeFormat(locale, { month: "long" }).format(new Date(Date.UTC(y ?? 2000, (m ?? 1) - 1, 15)));
}

export const plural = (n: number, one: string, many: string) => (new Intl.PluralRules(locale).select(n) === "one" ? one : many);

/**
 * Where to open a page of the site's blog: its canonical URL, or the same path on the site's
 * `store.viewBaseUrl` (a local stand-in or staging host) when one is set.
 */
export function viewUrl(site: { profile: { domain: string; store: { viewBaseUrl?: string | null } } }, url: string): string {
	const base = site.profile.store.viewBaseUrl;
	if (!base) return url;
	try {
		const u = new URL(url);
		if (u.hostname !== site.profile.domain && u.hostname !== `www.${site.profile.domain}`) return url;
		return `${base.replace(/\/$/, "")}${u.pathname}${u.search}${u.hash}`;
	} catch {
		return url;
	}
}
