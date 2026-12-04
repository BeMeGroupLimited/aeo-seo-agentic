// Container entry point. Validates the site profile before the server starts,
// so a missing or invalid SITE_PROFILE_JSON stops the container at once with
// a readable error instead of failing on the first request.
// Runs with Node's built-in type stripping (Node 22.18+).
import { parseSiteProfile, SiteProfileError } from "../src/lib/profile-schema.ts";

const SITE_PATH = "/blog"; // astro.config.mjs `base`

function fail(message: string): never {
	console.error(`[site-profile] ${message}`);
	process.exit(1);
}

const origin = process.env.EMDASH_SITE_URL;
if (!origin) fail("EMDASH_SITE_URL is not set. It is the client's public origin, e.g. https://bemeapp.ai.");
let parsedOrigin: string;
try {
	parsedOrigin = new URL(origin).origin;
} catch {
	fail(`EMDASH_SITE_URL is not a URL: ${origin}`);
}
const text = process.env.SITE_PROFILE_JSON;
if (!text) fail("SITE_PROFILE_JSON is not set. The engine provisions every site container with its site profile; see THEME.md.");
try {
	const profile = parseSiteProfile(text, "SITE_PROFILE_JSON", { origin: parsedOrigin, path: SITE_PATH });
	console.log(`[site-profile] ${profile.siteName} (${profile.domain}${profile.path}) is valid`);
} catch (error) {
	if (error instanceof SiteProfileError) fail(error.message);
	throw error;
}

await import("../dist/server/entry.mjs");
