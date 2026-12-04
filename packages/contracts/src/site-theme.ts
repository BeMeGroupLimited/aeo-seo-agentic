import { z } from "zod";
import type { CallToAction, SiteProfile } from "./site-profile.ts";

/**
 * The reader theme's site profile (apps/site/THEME.md): what a site container
 * gets as `SITE_PROFILE_JSON` and from `GET /internal/sites/:id/site-profile`.
 * `toReaderProfile` builds it from the engine's site profile, so a theme or
 * CTA edit in the admin reaches the blog without a rebuild or restart.
 */
export interface ReaderProfile {
	siteName: string;
	domain: string;
	path: string;
	language: string;
	legalName?: string;
	blog: { title: string; description?: string };
	logo: { text: string; src?: string; width?: number; height?: number };
	colors: { background: string; text: string; accent: string; muted: string; surface: string };
	fonts: {
		heading?: string;
		body?: string;
		cssUrl?: string;
		faces: { family: string; url: string; weight: number | string; style: "normal" | "italic" }[];
		headingWeight: number;
	};
	header: { label: string; href: string }[];
	headerCta?: string;
	footer: { heading?: string; links: { label: string; href: string }[] }[];
	ctas: { id: string; label: string; href: string; title?: string; text?: string }[];
}

// Contracts compile without DOM or Node types; URL exists in both runtimes.
declare const URL: new (input: string) => { hostname: string; protocol: string; pathname: string; search: string; hash: string; href: string };

const FONT_FAMILY = /^[A-Za-z0-9 _-]{1,64}$/;
const CTA_ID = /^[a-z0-9][a-z0-9-]{0,39}$/;

const clip = (s: string, max: number) => (s.length > max ? s.slice(0, max).trimEnd() : s);

/** The id a CTA is referenced by: its own id, else a slug of its label (unique per profile). */
export function ctaIds(ctas: readonly CallToAction[]): string[] {
	const seen = new Set<string>();
	return ctas.map((c, i) => {
		let id =
			c.id ??
			(c.label
				.toLowerCase()
				.replace(/[^a-z0-9]+/g, "-")
				.replace(/^-+|-+$/g, "")
				.slice(0, 32) || `cta-${i + 1}`);
		if (!CTA_ID.test(id)) id = `cta-${i + 1}`;
		let unique = id;
		for (let n = 2; seen.has(unique); n++) unique = `${id}-${n}`;
		seen.add(unique);
		return unique;
	});
}

/**
 * A link for the reader theme: same-domain URLs become root-relative paths
 * (they work on the client domain as is); https and mailto stay; anything
 * else (plain http, other schemes) is dropped.
 */
export function themeHref(url: string, domain: string): string | null {
	if (/^\/(?!\/)/.test(url) || /^#[A-Za-z0-9_-]+$/.test(url)) return /[\s"<>]/.test(url) ? null : url;
	if (/^mailto:[^\s"<>]+$/.test(url)) return url;
	let u: InstanceType<typeof URL>;
	try {
		u = new URL(url);
	} catch {
		return null;
	}
	const host = u.hostname.toLowerCase();
	if ((u.protocol === "https:" || u.protocol === "http:") && (host === domain || host === `www.${domain}`)) {
		const path = `${u.pathname}${u.search}${u.hash}`;
		return /[\s"<>]/.test(path) ? null : path;
	}
	if (u.protocol !== "https:") return null;
	return /[\s"<>]/.test(u.href) ? null : u.href;
}

/** Build the reader theme's site profile from the engine's site profile. */
export function toReaderProfile(profile: SiteProfile): ReaderProfile {
	const t = profile.theme;
	const c = t.colours;
	const link = (label: string, url: string) => {
		const href = themeHref(url, profile.domain);
		return href ? [{ label: clip(label.trim(), 60), href }] : [];
	};
	const ids = ctaIds(profile.callsToAction);
	const ctas = profile.callsToAction.slice(0, 12).flatMap((cta, i) => {
		const href = themeHref(cta.url, profile.domain);
		if (!href) return [];
		return [
			{
				id: ids[i]!,
				label: clip(cta.label.trim(), 60),
				href,
				...(cta.title ? { title: cta.title } : {}),
				...(cta.text ? { text: cta.text } : {}),
			},
		];
	});
	const footer = t.footerGroups.length
		? t.footerGroups.map((g) => ({ ...(g.heading ? { heading: g.heading } : {}), links: g.links.map((l) => ({ label: l.label, href: l.href })) }))
		: t.footerLinks.length
			? [{ links: t.footerLinks.flatMap((l) => link(l.label, l.url)).slice(0, 12) }].filter((g) => g.links.length > 0)
			: [];
	const heading = FONT_FAMILY.test(t.fonts.heading) ? t.fonts.heading : undefined;
	const body = FONT_FAMILY.test(t.fonts.body) ? t.fonts.body : undefined;
	const logoSrc = t.logo?.src ?? (t.logoUrl ? (themeHref(t.logoUrl, profile.domain) ?? undefined) : undefined);
	return {
		siteName: clip(profile.name, 60),
		domain: profile.domain,
		path: profile.path,
		language: profile.language,
		...(t.legalName ? { legalName: t.legalName } : {}),
		blog: { title: t.blog.title, ...(t.blog.description ? { description: t.blog.description } : {}) },
		logo: {
			text: clip(t.logo?.text ?? profile.name, 40),
			...(logoSrc && !/[\s"'()\\<>]/.test(logoSrc) ? { src: logoSrc } : {}),
			...(t.logo?.width ? { width: t.logo.width } : {}),
			...(t.logo?.height ? { height: t.logo.height } : {}),
		},
		colors: { background: c.background, text: c.text, accent: c.accent, muted: c.muted, surface: c.surface },
		fonts: {
			...(heading ? { heading } : {}),
			...(body ? { body } : {}),
			...(t.fonts.cssUrl ? { cssUrl: t.fonts.cssUrl } : {}),
			faces: t.fonts.faces.filter((f) => f.family === heading || f.family === body),
			headingWeight: t.fonts.headingWeight,
		},
		header: t.headerLinks.flatMap((l) => link(l.label, l.url)).slice(0, 8),
		...(t.headerCta && ctas.some((x) => x.id === t.headerCta) ? { headerCta: t.headerCta } : {}),
		footer,
		ctas,
	};
}

// --- contrast (the same WCAG AA checks the site container applies; THEME.md)

function luminance(hex: string): number {
	const full = hex.length === 4 ? `#${hex[1]}${hex[1]}${hex[2]}${hex[2]}${hex[3]}${hex[3]}` : hex;
	const channel = (offset: number) => {
		const value = Number.parseInt(full.slice(offset, offset + 2), 16) / 255;
		return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
	};
	return 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
}

/** WCAG contrast ratio between two hex colours (1 to 21). */
export function contrastRatio(a: string, b: string): number {
	const [high, low] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
	return (high + 0.05) / (low + 0.05);
}

export interface ThemeIssue {
	path: string;
	message: string;
}

/**
 * Problems that would make a site container refuse the theme: contrast below
 * WCAG AA, and font faces that belong to neither the heading nor body family.
 * The site keeps its last good profile in that case, so the admin API rejects
 * such an edit up front.
 */
export function themeIssues(profile: SiteProfile): ThemeIssue[] {
	const { background, text, muted, surface, accent } = profile.theme.colours;
	const issues: ThemeIssue[] = [];
	const pairs: [string, string, string, string, number][] = [
		["text", text, "background", background, 4.5],
		["text", text, "surface", surface, 4.5],
		["muted", muted, "background", background, 4.5],
		["muted", muted, "surface", surface, 4.5],
		["accent", accent, "background", background, 3],
	];
	for (const [name, fg, bgName, bg, min] of pairs) {
		const ratio = contrastRatio(fg, bg);
		if (ratio < min) issues.push({ path: `theme.colours.${name}`, message: `${name} on ${bgName} has contrast ${ratio.toFixed(2)}:1, below the ${min}:1 WCAG AA minimum` });
	}
	const buttonText = contrastRatio("#ffffff", accent) >= contrastRatio(text, accent) ? "#ffffff" : text;
	if (contrastRatio(buttonText, accent) < 4.5) {
		issues.push({ path: "theme.colours.accent", message: `neither white nor the text colour reaches 4.5:1 on the accent, so button labels would be unreadable` });
	}
	const { heading, body, faces } = profile.theme.fonts;
	faces.forEach((f, i) => {
		if (f.family !== heading && f.family !== body) issues.push({ path: `theme.fonts.faces.${i}.family`, message: `"${f.family}" is neither fonts.heading nor fonts.body` });
	});
	return issues;
}

// --- store status (admin API)

export const STORE_STATUSES = ["connected", "not_provisioned", "unreachable"] as const;
export const StoreStatusResponseSchema = z.object({
	/** connected: the store answered with the site's token; not_provisioned: no store URL or token yet; unreachable: it did not answer, or refused the token. */
	status: z.enum(STORE_STATUSES),
	kind: z.literal("emdash"),
	baseUrl: z.string().nullable(),
	hasToken: z.boolean(),
	/** Why it is not connected, for people. */
	detail: z.string().nullable(),
	checkedAt: z.iso.datetime(),
});
export type StoreStatusResponse = z.infer<typeof StoreStatusResponseSchema>;
