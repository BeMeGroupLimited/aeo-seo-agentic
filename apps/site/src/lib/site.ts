// Every public URL the theme prints (canonical, og:url, JSON-LD, links) is built
// from site configuration only: EMDASH_SITE_URL (the client origin) plus Astro's
// base (the site path). Never from Astro.url, Host or X-Forwarded-Host.

const TRAILING_SLASHES = /\/+$/;

/** The site path without a trailing slash, e.g. "/blog". */
export const basePath = import.meta.env.BASE_URL.replace(TRAILING_SLASHES, "");

/** The client origin from site config, e.g. "https://bemeapp.ai". */
export function siteOrigin(): string {
	const raw = process.env.EMDASH_SITE_URL;
	if (!raw) {
		throw new Error("EMDASH_SITE_URL is not set: public URLs come from site config only");
	}
	return new URL(raw).origin;
}

/** Absolute public URL on the client domain for a path under the site path. */
export function publicUrl(path = ""): string {
	return `${siteOrigin()}${basePath}${path}`;
}

/** Root-relative link under the site path, for links inside the page. */
export function sitePath(path = ""): string {
	return `${basePath}${path}`;
}

/** Absolute URL for a client-domain path or an absolute URL (logo, links). */
export function absoluteUrl(pathOrUrl: string): string {
	return new URL(pathOrUrl, `${siteOrigin()}/`).toString();
}

/** Serialize JSON-LD safely for a <script> element. */
export function jsonLd(value: unknown): string {
	return JSON.stringify(value)
		.replace(/</g, "\\u003c")
		.replace(/\u2028/g, "\\u2028")
		.replace(/\u2029/g, "\\u2029");
}
