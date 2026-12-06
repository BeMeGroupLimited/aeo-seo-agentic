import { z } from "zod";
import { GateThresholdsSchema } from "./writing.ts";

/**
 * Site profile: the data that makes a site different (spec glossary).
 * Everything client-specific lives here, never in engine code.
 */

const hostname = z
	.string()
	.trim()
	.toLowerCase()
	.regex(/^(?=.{1,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/, "must be a bare hostname such as bemeapp.ai");

const sitePath = z
	.string()
	.trim()
	.regex(/^\/[a-z0-9][a-z0-9/_-]*[a-z0-9]$|^\/[a-z0-9]$/i, "must start with / and contain no trailing slash, e.g. /blog");

const colour = z.string().regex(/^#[0-9a-f]{6}$/i, "must be a hex colour such as #112233");

export const NavLinkSchema = z.object({
	label: z.string().min(1).max(60),
	url: z.url(),
});
export type NavLink = z.infer<typeof NavLinkSchema>;

/**
 * A path on the client domain ("/fonts/a.woff2") or an https URL. No quotes,
 * spaces or brackets, so it can never break out of a CSS url().
 */
const assetUrl = z
	.string()
	.max(500)
	.refine(
		(value) => /^\/(?!\/)[^\s"'()\\<>]*$/.test(value) || /^https:\/\/[^\s"'()\\<>]+$/.test(value),
		"must be a root-relative path (/fonts/a.woff2) or an https URL, with no quotes, spaces or brackets",
	);

/** A link target in the reader theme: a client-domain path, an #anchor, an https URL or mailto:. */
export const ThemeHrefSchema = z
	.string()
	.max(500)
	.refine(
		(value) => /^\/(?!\/)[^\s"<>]*$/.test(value) || /^#[A-Za-z0-9_-]+$/.test(value) || /^https:\/\/[^\s"<>]+$/.test(value) || /^mailto:[^\s"<>]+$/.test(value),
		"must be a root-relative path, an https URL or a mailto: link",
	);

/** A font family name ("Inter") or a CSS generic family; letters, digits, spaces, _ and - only. */
const fontFamily = z
	.string()
	.trim()
	.min(1)
	.max(64)
	.regex(/^[A-Za-z0-9 _-]+$/, "must be a plain family name such as Inter");

export const FontFaceSchema = z.object({
	family: fontFamily,
	url: assetUrl,
	weight: z.union([z.int().min(100).max(900), z.string().regex(/^[1-9]00 [1-9]00$/)]).default(400),
	style: z.enum(["normal", "italic"]).default("normal"),
});

/**
 * The reader theme (apps/site/THEME.md). The engine serves it to each site
 * container as `SITE_PROFILE_JSON` (see `toReaderProfile` in site-theme.ts).
 * The first five fields predate THEME.md; the rest use THEME.md's names.
 */
export const ThemeSchema = z.object({
	/** Logo image, absolute URL. `logo.src` (THEME.md) takes precedence. */
	logoUrl: z.url().nullable().default(null),
	colours: z
		.object({
			primary: colour.default("#111111"),
			/** Links' underline, focus ring and buttons; never used for text. */
			accent: colour.default("#3355ff"),
			background: colour.default("#ffffff"),
			/** Body text and headings. */
			text: colour.default("#111111"),
			/** Secondary text: dates, captions, nav links. */
			muted: colour.default("#5f6368"),
			/** The answer panel, stats and footer. */
			surface: colour.default("#f5f5f7"),
		})
		.prefault({}),
	fonts: z
		.object({
			heading: z.string().min(1).max(120).default("system-ui"),
			body: z.string().min(1).max(120).default("system-ui"),
			/** Weight for headings; one the heading font ships. */
			headingWeight: z.int().min(100).max(900).multipleOf(100).default(600),
			/** A stylesheet with @font-face rules (for example Google Fonts). */
			cssUrl: assetUrl.nullable().default(null),
			/** Font files to declare with @font-face, when there is no stylesheet. */
			faces: z.array(FontFaceSchema).max(12).default([]),
		})
		.prefault({}),
	headerLinks: z.array(NavLinkSchema).max(12).default([]),
	footerLinks: z.array(NavLinkSchema).max(24).default([]),
	/** The wordmark: alt text of the logo image, or shown as text without one. Default: the site name. */
	logo: z
		.object({
			text: z.string().trim().min(1).max(40).optional(),
			src: assetUrl.optional(),
			width: z.int().min(1).max(4000).optional(),
			height: z.int().min(1).max(4000).optional(),
		})
		.nullable()
		.default(null),
	/** Legal name for the copyright line and JSON-LD publisher. Default: the site name. */
	legalName: z.string().trim().min(1).max(100).nullable().default(null),
	blog: z
		.object({
			title: z.string().trim().min(1).max(60).default("Blog"),
			description: z.string().trim().min(1).max(200).nullable().default(null),
		})
		.prefault({}),
	/** A header button: the id of one of the site's calls to action. */
	headerCta: z.string().nullable().default(null),
	/** Footer link groups (THEME.md `footer`). When empty, `footerLinks` form one group. */
	footerGroups: z
		.array(
			z.object({
				heading: z.string().trim().min(1).max(40).optional(),
				links: z.array(z.object({ label: z.string().trim().min(1).max(60), href: ThemeHrefSchema })).min(1).max(12),
			}),
		)
		.max(6)
		.default([]),
});
export type Theme = z.infer<typeof ThemeSchema>;

export const CTA_PLACEMENTS = ["top", "inline", "end", "sidebar"] as const;
export const CallToActionSchema = z.object({
	/** Stable id posts reference (draft `cta`, block `cta`). Default: derived from the label. */
	id: z
		.string()
		.regex(/^[a-z0-9][a-z0-9-]{0,39}$/, "must be a lowercase slug such as signup")
		.optional(),
	label: z.string().min(1).max(80),
	url: z.url(),
	placement: z.enum(CTA_PLACEMENTS),
	/** Heading of the call-to-action panel at the end of a post. */
	title: z.string().trim().min(1).max(90).optional(),
	/** One sentence under the heading. */
	text: z.string().trim().min(1).max(200).optional(),
});
export type CallToAction = z.infer<typeof CallToActionSchema>;

export const FRAMEWORKS = ["vite", "nextjs", "astro", "nuxt", "sveltekit", "wordpress", "webflow", "static", "other"] as const;
export const HOOKUP_LEVELS = ["A", "B", "C"] as const;

/**
 * The site's square icon in the admin (sidebar, site switcher, site list). Never shown to
 * readers. Either an https URL (for example the site's favicon), or a small PNG the admin
 * cropped and resized and stores inline as a data URL, so no file storage is needed. Inline
 * SVG is refused: it can carry scripts.
 */
export const SiteIconSchema = z
	.string()
	.max(140_000, "Use an image under 100 KB")
	.refine((v) => {
		if (/^data:image\/png;base64,[A-Za-z0-9+/]+={0,2}$/.test(v)) return true;
		try {
			return new URL(v).protocol === "https:";
		} catch {
			return false;
		}
	}, "Use an https address or upload a PNG");

export const SiteProfileSchema = z.object({
	name: z.string().trim().min(1).max(120),
	domain: hostname,
	icon: SiteIconSchema.nullable().default(null),
	path: sitePath.default("/blog"),
	framework: z.enum(FRAMEWORKS).default("other"),
	/** A subdomain, B path rewrite (default), C framework package (later). */
	hookupLevel: z.enum(HOOKUP_LEVELS).default("B"),
	/** Only English is produced in v1. */
	language: z.literal("en").default("en"),
	theme: ThemeSchema.prefault({}),
	callsToAction: z.array(CallToActionSchema).max(20).default([]),
	allowedOutboundDomains: z.array(hostname).max(200).default([]),
	forbiddenClaims: z.array(z.string().trim().min(1).max(500)).max(200).default([]),
	forbiddenTopics: z.array(z.string().trim().min(1).max(200)).max(200).default([]),
	/** IANA time zone; all schedules run in it. */
	timeZone: z
		.string()
		.default("UTC")
		.refine((tz) => {
			try {
				new Intl.DateTimeFormat("en", { timeZone: tz });
				return true;
			} catch {
				return false;
			}
		}, "must be an IANA time zone such as Asia/Singapore"),
	dailyCap: z.int().min(0).max(50).default(1),
	monthlyBudgetUsd: z.number().min(0).max(10_000).default(150),
	/** New sites start paused so nothing publishes until an operator switches them on. */
	paused: z.boolean().default(true),
	/** Pages per crawl (knowledge `crawl` job); a run's input may lower it. */
	crawlMaxPages: z.int().min(1).max(500).default(40),
	/**
	 * The site's code repository, read-only. `github` uses the per-site secret
	 * `github-token`; `local` (a checkout path on the worker) is for development
	 * only and is refused when NODE_ENV=production. A site with a repo cannot be
	 * resumed until it is connected and `code-read` has succeeded once.
	 */
	repo: z
		.object({
			provider: z.enum(["github", "local", "none"]).default("none"),
			url: z.url().nullable().default(null),
			path: z.string().min(1).max(1000).nullable().default(null),
			connected: z.boolean().default(false),
		})
		.prefault({}),
	/** Gate thresholds (facts, rules, original, structure, review); see GateThresholdsSchema. */
	gates: GateThresholdsSchema.prefault({}),
	store: z
		.object({
			kind: z.literal("emdash").default("emdash"),
			baseUrl: z.url().nullable().default(null),
			/**
			 * Where people can open the blog when that is not yet the site's own domain: a local
			 * stand-in or a staging host (set by `pnpm site:provision`). The admin's "View on site"
			 * links go here; canonical URLs, sitemaps and JSON-LD always use the domain.
			 */
			viewBaseUrl: z.url().nullable().default(null),
		})
		.prefault({}),
});
export type SiteProfile = z.infer<typeof SiteProfileSchema>;
/** What an operator may send: every field except name and domain is optional. */
export type SiteProfileInput = z.input<typeof SiteProfileSchema>;

function withoutDefault(schema: z.ZodType): z.ZodType {
	if (schema instanceof z.ZodDefault || schema instanceof z.ZodPrefault) return schema.unwrap() as z.ZodType;
	return schema;
}

const patchShape = Object.fromEntries(
	Object.entries(SiteProfileSchema.shape)
		.filter(([key]) => key !== "paused")
		.map(([key, schema]) => [key, withoutDefault(schema).optional()]),
) as { [K in Exclude<keyof typeof SiteProfileSchema.shape, "paused">]: z.ZodOptional<z.ZodType<SiteProfile[K], z.input<(typeof SiteProfileSchema.shape)[K]>>> };

/**
 * A partial profile update. Fields that are absent stay as they are; a field
 * that is present replaces the stored value as a whole (send the full `theme`
 * object to change one colour). `paused` changes only through pause/resume.
 */
export const SiteProfilePatchSchema = z.object(patchShape).strict();
export type SiteProfilePatch = z.infer<typeof SiteProfilePatchSchema>;

/** A slug used in engine URLs such as `/s/{site}/...`. */
export const SiteSlugSchema = z
	.string()
	.regex(/^[a-z0-9](?:[a-z0-9-]{0,46}[a-z0-9])?$/, "lowercase letters, digits and dashes");

export const SiteSchema = z.object({
	id: z.uuid(),
	slug: SiteSlugSchema,
	profile: SiteProfileSchema,
	createdAt: z.iso.datetime(),
	updatedAt: z.iso.datetime(),
});
export type Site = z.infer<typeof SiteSchema>;

/** Derive the default slug from a domain: `bemeapp.ai` → `bemeapp-ai`. */
export function slugFromDomain(domain: string): string {
	return domain
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, "-")
		.replace(/^-+|-+$/g, "")
		.slice(0, 48);
}

/** Canonical URL of a post, taken from the site profile only (never from request headers). */
export function canonicalUrl(profile: Pick<SiteProfile, "domain" | "path">, slug: string): string {
	return `https://${profile.domain}${profile.path}/${slug}`;
}
