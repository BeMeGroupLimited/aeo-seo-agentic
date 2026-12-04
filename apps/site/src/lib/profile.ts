// Reads the site profile at runtime, so one image serves every site and a theme
// edit needs no rebuild.
//
// - SITE_PROFILE_JSON (required): the profile as a JSON object. The engine sets
//   it when it provisions the site container. scripts/start.ts validates it
//   before the server starts, so a bad value stops the container at once.
// - SITE_PROFILE_URL (optional): an engine-internal endpoint that returns the
//   same JSON. It is fetched at most once a minute (SITE_PROFILE_TTL_SECONDS); when it fails or returns an
//   invalid profile, the last good profile is kept (first the env value), so a
//   broken admin edit never takes a blog down.
// - SITE_PROFILE_TOKEN (optional): sent as a bearer token to SITE_PROFILE_URL
//   (the engine's per-site internal token).
import { basePath, siteOrigin } from "./site";
import { parseSiteProfile, type SiteProfile } from "./profile-schema";

export type { Cta, SiteProfile } from "./profile-schema";

// SITE_PROFILE_TTL_SECONDS overrides the refresh interval (the demo uses 2 s).
const TTL_MS = Math.max(1, Number(process.env.SITE_PROFILE_TTL_SECONDS) || 60) * 1000;
const FETCH_TIMEOUT_MS = 1_500;

interface CacheEntry {
	profile: SiteProfile;
	fetchedAt: number;
}

let envProfile: SiteProfile | undefined;
let remote: CacheEntry | undefined;
let inflight: Promise<void> | undefined;

function expected() {
	return { origin: siteOrigin(), path: basePath };
}

function fromEnv(): SiteProfile {
	if (!envProfile) {
		const text = process.env.SITE_PROFILE_JSON;
		if (!text) throw new Error("SITE_PROFILE_JSON is not set: every site needs its site profile");
		envProfile = parseSiteProfile(text, "SITE_PROFILE_JSON", expected());
	}
	return envProfile;
}

async function refresh(url: string): Promise<void> {
	try {
		// SITE_PROFILE_TOKEN: the site's own internal token for the engine endpoint.
		const token = process.env.SITE_PROFILE_TOKEN;
		const response = await fetch(url, {
			headers: { Accept: "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
			signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
		});
		if (!response.ok) throw new Error(`HTTP ${response.status}`);
		const profile = parseSiteProfile(await response.text(), "SITE_PROFILE_URL", expected());
		remote = { profile, fetchedAt: Date.now() };
	} catch (error) {
		// Keep serving the last good profile; try again after the TTL.
		console.warn(`[site-profile] SITE_PROFILE_URL failed, keeping the last good profile: ${(error as Error).message}`);
		if (remote) remote.fetchedAt = Date.now();
		else remote = { profile: fromEnv(), fetchedAt: Date.now() };
	}
}

/** The current site profile. */
export async function getSiteProfile(): Promise<SiteProfile> {
	const fallback = fromEnv();
	const url = process.env.SITE_PROFILE_URL;
	if (!url) return fallback;
	if (!remote || Date.now() - remote.fetchedAt > TTL_MS) {
		inflight ??= refresh(url).finally(() => {
			inflight = undefined;
		});
		// The first request waits for the fetch; later ones serve the cached
		// profile while a refresh runs.
		if (!remote) await inflight;
	}
	return remote?.profile ?? fallback;
}
