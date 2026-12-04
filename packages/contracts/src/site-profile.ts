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

export const ThemeSchema = z.object({
	logoUrl: z.url().nullable().default(null),
	colours: z
		.object({
			primary: colour.default("#111111"),
			accent: colour.default("#3355ff"),
			background: colour.default("#ffffff"),
			text: colour.default("#111111"),
		})
		.prefault({}),
	fonts: z
		.object({
			heading: z.string().min(1).max(120).default("system-ui"),
			body: z.string().min(1).max(120).default("system-ui"),
		})
		.prefault({}),
	headerLinks: z.array(NavLinkSchema).max(12).default([]),
	footerLinks: z.array(NavLinkSchema).max(24).default([]),
});
export type Theme = z.infer<typeof ThemeSchema>;

export const CTA_PLACEMENTS = ["top", "inline", "end", "sidebar"] as const;
export const CallToActionSchema = z.object({
	label: z.string().min(1).max(80),
	url: z.url(),
	placement: z.enum(CTA_PLACEMENTS),
});
export type CallToAction = z.infer<typeof CallToActionSchema>;

export const FRAMEWORKS = ["vite", "nextjs", "astro", "nuxt", "sveltekit", "wordpress", "webflow", "static", "other"] as const;
export const HOOKUP_LEVELS = ["A", "B", "C"] as const;

export const SiteProfileSchema = z.object({
	name: z.string().trim().min(1).max(120),
	domain: hostname,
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
