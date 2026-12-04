// The site profile theme: everything that makes one site's blog look like its
// client's own site. One image serves every site; this JSON is the only
// per-site input besides the database and the public origin. The shape is
// documented in THEME.md; keep the two in step.
//
// Every value here ends up in HTML or CSS, so each one is validated tightly
// enough that it cannot break out of its attribute or declaration.
//
// Plain TypeScript with erasable syntax only: scripts/start.ts runs this file
// directly with Node's type stripping to validate the profile before the
// server starts.
import { z } from "zod";

/** #rgb or #rrggbb. Hex only, so a value can never escape a CSS declaration. */
const color = z
	.string()
	.regex(/^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/, "must be a hex colour such as #181528");

/**
 * A font family name, quoted when used ("Inter"), or a CSS generic family
 * (serif, sans-serif, system-ui, monospace) used as is. Letters, digits,
 * spaces, _ and - only.
 */
const fontFamily = z
	.string()
	.trim()
	.min(1)
	.max(64)
	.regex(/^[A-Za-z0-9 _-]+$/, "must be a plain family name such as Inter");

/** A path on the client domain ("/pricing", "/#features") or an https URL. */
const assetUrl = z
	.string()
	.max(500)
	.refine(
		(value) => /^\/(?!\/)[^\s"'()\\<>]*$/.test(value) || /^https:\/\/[^\s"'()\\<>]+$/.test(value),
		"must be a root-relative path (/fonts/a.woff2) or an https URL, with no quotes, spaces or brackets",
	);

/** A link target: a client-domain path, an https URL, or mailto:. */
const href = z
	.string()
	.max(500)
	.refine(
		(value) =>
			/^\/(?!\/)[^\s"<>]*$/.test(value) ||
			/^#[A-Za-z0-9_-]+$/.test(value) ||
			/^https:\/\/[^\s"<>]+$/.test(value) ||
			/^mailto:[^\s"<>]+$/.test(value),
		"must be a root-relative path, an https URL or a mailto: link",
	);

const label = z.string().trim().min(1).max(60);

const link = z.object({ label, href }).strict();

const fontFace = z
	.object({
		family: fontFamily,
		url: assetUrl,
		weight: z.union([z.number().int().min(100).max(900), z.string().regex(/^[1-9]00 [1-9]00$/)]).default(400),
		style: z.enum(["normal", "italic"]).default("normal"),
	})
	.strict();

const cta = z
	.object({
		/** Stable id that posts reference (post field `cta`, Portable Text `cta.ctaId`). */
		id: z.string().regex(/^[a-z0-9][a-z0-9-]{0,39}$/, "must be a lowercase slug such as signup"),
		/** Button text. Verb first, specific ("Create your BeMe"). */
		label,
		href,
		/** Heading of the call-to-action panel at the end of a post. */
		title: z.string().trim().min(1).max(90).optional(),
		/** One sentence under the heading. */
		text: z.string().trim().min(1).max(200).optional(),
	})
	.strict();

/** WCAG relative luminance of a hex colour. */
export function luminance(hex: string): number {
	const full = hex.length === 4 ? `#${hex[1]}${hex[1]}${hex[2]}${hex[2]}${hex[3]}${hex[3]}` : hex;
	const channel = (offset: number) => {
		const value = Number.parseInt(full.slice(offset, offset + 2), 16) / 255;
		return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
	};
	return 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
}

/** WCAG contrast ratio between two hex colours (1 to 21). */
export function contrast(a: string, b: string): number {
	const [high, low] = [luminance(a), luminance(b)].sort((x, y) => y - x);
	return (high + 0.05) / (low + 0.05);
}

/**
 * Text colour for buttons filled with the accent: white or the profile's text
 * colour, whichever reads better on the accent.
 */
export function onAccent(colors: { accent: string; text: string }): string {
	return contrast("#ffffff", colors.accent) >= contrast(colors.text, colors.accent) ? "#ffffff" : colors.text;
}

export const siteProfileSchema = z
	.object({
		siteName: z.string().trim().min(1).max(60),
		/** The client's public host, e.g. "bemeapp.ai". Must match EMDASH_SITE_URL. */
		domain: z
			.string()
			.regex(/^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/, "must be a lowercase host name such as bemeapp.ai"),
		/** The site path. Must match the image's Astro base ("/blog"). */
		path: z.string().regex(/^\/[a-z0-9-]+$/, "must look like /blog"),
		/** BCP 47 language tag for <html lang>. */
		language: z.string().regex(/^[a-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/).default("en"),
		/** Legal name for the copyright line and JSON-LD publisher. Defaults to siteName. */
		legalName: z.string().trim().min(1).max(100).optional(),
		blog: z
			.object({
				title: z.string().trim().min(1).max(60).default("Blog"),
				description: z.string().trim().min(1).max(200).optional(),
			})
			.strict()
			.default({ title: "Blog" }),
		logo: z
			.object({
				/** The wordmark text. Used as the logo's alt text, or shown as text when there is no src. */
				text: z.string().trim().min(1).max(40),
				src: assetUrl.optional(),
				/** Intrinsic size of the image, for layout stability and aspect ratio. */
				width: z.number().int().min(1).max(4000).optional(),
				height: z.number().int().min(1).max(4000).optional(),
			})
			.strict(),
		colors: z
			.object({
				background: color,
				text: color,
				accent: color,
				muted: color,
				surface: color,
			})
			.strict(),
		fonts: z
			.object({
				heading: fontFamily.optional(),
				body: fontFamily.optional(),
				/** A stylesheet with @font-face rules (for example Google Fonts). */
				cssUrl: assetUrl.optional(),
				/** Font files to declare with @font-face, when there is no stylesheet. */
				faces: z.array(fontFace).max(12).default([]),
				/** Weight for headings, matching a weight the heading font ships. */
				headingWeight: z.number().int().min(100).max(900).multipleOf(100).default(600),
			})
			.strict()
			.default({ faces: [], headingWeight: 600 }),
		header: z.array(link).max(8).default([]),
		/** Optional header button: the id of one of `ctas`. */
		headerCta: z.string().optional(),
		footer: z
			.array(
				z
					.object({
						heading: z.string().trim().min(1).max(40).optional(),
						links: z.array(link).min(1).max(12),
					})
					.strict(),
			)
			.max(6)
			.default([]),
		ctas: z.array(cta).max(12).default([]),
	})
	.strict()
	.superRefine((profile, ctx) => {
		const ids = new Set<string>();
		for (const [index, item] of profile.ctas.entries()) {
			if (ids.has(item.id)) {
				ctx.addIssue({ code: "custom", path: ["ctas", index, "id"], message: `duplicate cta id "${item.id}"` });
			}
			ids.add(item.id);
		}
		if (profile.headerCta && !ids.has(profile.headerCta)) {
			ctx.addIssue({ code: "custom", path: ["headerCta"], message: `no cta with id "${profile.headerCta}"` });
		}
		// WCAG AA: 4.5:1 for text, 3:1 for the accent (focus ring, link underline,
		// button edge). The theme never sets body text in the accent colour.
		const { background, text, muted, surface, accent } = profile.colors;
		const pairs: Array<[string, string, string, number]> = [
			["text", text, "background", 4.5],
			["text", text, "surface", 4.5],
			["muted", muted, "background", 4.5],
			["muted", muted, "surface", 4.5],
			["accent", accent, "background", 3],
		];
		const colorOf: Record<string, string> = { background, surface };
		for (const [name, fg, bgName, min] of pairs) {
			const ratio = contrast(fg, colorOf[bgName]);
			if (ratio < min) {
				ctx.addIssue({
					code: "custom",
					path: ["colors", name],
					message: `${name} on ${bgName} has contrast ${ratio.toFixed(2)}:1, below the ${min}:1 WCAG AA minimum`,
				});
			}
		}
		const buttonText = onAccent(profile.colors);
		if (contrast(buttonText, accent) < 4.5) {
			ctx.addIssue({
				code: "custom",
				path: ["colors", "accent"],
				message: `neither white nor the text colour reaches 4.5:1 on the accent (best ${contrast(buttonText, accent).toFixed(2)}:1), so button labels would be unreadable`,
			});
		}
		for (const [index, face] of profile.fonts.faces.entries()) {
			if (face.family !== profile.fonts.heading && face.family !== profile.fonts.body) {
				ctx.addIssue({
					code: "custom",
					path: ["fonts", "faces", index, "family"],
					message: `"${face.family}" is neither fonts.heading nor fonts.body`,
				});
			}
		}
	});

export type SiteProfile = z.output<typeof siteProfileSchema>;
export type SiteProfileInput = z.input<typeof siteProfileSchema>;
export type Cta = SiteProfile["ctas"][number];

export class SiteProfileError extends Error {
	constructor(message: string) {
		super(message);
		this.name = "SiteProfileError";
	}
}

/** Human-readable list of every problem, one per line, with the JSON path. */
export function describeIssues(error: z.ZodError): string {
	return error.issues
		.map((issue) => `  - ${issue.path.length > 0 ? issue.path.join(".") : "(root)"}: ${issue.message}`)
		.join("\n");
}

/**
 * Parse and validate a profile from JSON text. `source` names where the text
 * came from, for the error message. Checks the profile against the image's
 * fixed settings: the public origin (EMDASH_SITE_URL) and the site path (base).
 */
export function parseSiteProfile(
	text: string,
	source: string,
	expected: { origin: string; path: string },
): SiteProfile {
	let raw: unknown;
	try {
		raw = JSON.parse(text);
	} catch (error) {
		throw new SiteProfileError(`${source} is not valid JSON: ${(error as Error).message}`);
	}
	const result = siteProfileSchema.safeParse(raw);
	if (!result.success) {
		throw new SiteProfileError(`${source} is not a valid site profile:\n${describeIssues(result.error)}`);
	}
	const profile = result.data;
	const host = new URL(expected.origin).host;
	if (profile.domain !== host) {
		throw new SiteProfileError(
			`${source}: domain "${profile.domain}" does not match EMDASH_SITE_URL (${expected.origin}). Both name the client's public host.`,
		);
	}
	if (profile.path !== expected.path) {
		throw new SiteProfileError(
			`${source}: path "${profile.path}" does not match this image's site path "${expected.path}".`,
		);
	}
	return profile;
}
