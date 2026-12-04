/**
 * Engine-internal routes for the site containers (not under /api, no operator
 * session). Only reachable with the per-site internal token, which is derived
 * from ENGINE_INTERNAL_KEY and the site id, so nothing extra is stored:
 *
 *   GET /internal/sites/:id/site-profile
 *     Authorization: Bearer <siteProfileToken(key, siteId)>
 *     → the reader theme's site profile (apps/site/THEME.md), the same shape
 *       as the container's SITE_PROFILE_JSON. The site fetches it at most once
 *       per SITE_PROFILE_TTL_SECONDS, so an admin theme edit shows on the blog
 *       without a restart.
 *
 * Without ENGINE_INTERNAL_KEY the routes answer 404.
 */
import { toReaderProfile } from "@aeo/contracts";
import type { Hono } from "hono";
import { createHmac, timingSafeEqual } from "node:crypto";
import type { Database } from "../db/scoped.ts";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The bearer token a site container sends for its own profile. */
export function siteProfileToken(internalKey: string, siteId: string): string {
	return createHmac("sha256", internalKey).update(`site-profile|${siteId.toLowerCase()}`).digest("base64url");
}

function tokenMatches(expected: string, header: string | undefined): boolean {
	const m = /^Bearer\s+(\S+)$/i.exec(header ?? "");
	if (!m) return false;
	const a = Buffer.from(expected);
	const b = Buffer.from(m[1]!);
	return a.length === b.length && timingSafeEqual(a, b);
}

export function registerInternalRoutes(app: Hono<any>, deps: { db: Database; internalKey?: string | null }) {
	const notFound = { error: { code: "not_found", message: "no such route" } };
	app.get("/internal/sites/:id/site-profile", async (c) => {
		const key = deps.internalKey;
		const id = c.req.param("id");
		if (!key || !UUID.test(id)) return c.json(notFound, 404);
		if (!tokenMatches(siteProfileToken(key, id), c.req.header("authorization"))) {
			return c.json({ error: { code: "unauthorized", message: "send the site's internal token" } }, 401);
		}
		const site = await deps.db.sites.find(id);
		if (!site) return c.json(notFound, 404);
		c.header("Cache-Control", "no-store");
		return c.json(toReaderProfile(site.profile));
	});
}
