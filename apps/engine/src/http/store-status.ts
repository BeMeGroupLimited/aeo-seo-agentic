/**
 * GET /api/sites/:id/store/status → StoreStatusResponse
 *
 * Whether the site's store is usable, for the admin's site setup screen:
 *   not_provisioned  no store URL or no Author token yet (run `pnpm site:provision <site>`)
 *   unreachable      the store did not answer, or refused the site's token
 *   connected        the store answered an authenticated read
 * The token is only sent to the store, never returned.
 */
import type { StoreStatusResponse } from "@aeo/contracts";
import type { Hono } from "hono";
import type { Clock } from "../clock.ts";
import { NotFoundError } from "../errors.ts";
import type { Secrets } from "../secrets/index.ts";
import type { SitesService } from "../sites/index.ts";
import { EMDASH_TOKEN_SECRET } from "../stores/emdash/index.ts";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function registerStoreStatusRoute(
	app: Hono<any>,
	deps: { sites: SitesService; secrets: Secrets; clock: Clock; fetch?: typeof fetch; timeoutMs?: number },
) {
	const doFetch = deps.fetch ?? fetch;
	app.get("/api/sites/:id/store/status", async (c) => {
		const id = c.req.param("id");
		if (!UUID.test(id)) throw new NotFoundError("site");
		const site = await deps.sites.get(id);
		const baseUrl = site.profile.store.baseUrl;
		const token = await deps.secrets.forSite(id).reveal(EMDASH_TOKEN_SECRET);
		const res = (status: StoreStatusResponse["status"], detail: string | null): StoreStatusResponse => ({
			status,
			kind: site.profile.store.kind,
			baseUrl,
			hasToken: token !== null,
			detail,
			checkedAt: deps.clock.now().toISOString(),
		});
		if (!baseUrl || !token) {
			return c.json(res("not_provisioned", !baseUrl ? "the site has no store URL yet" : `the site has no ${EMDASH_TOKEN_SECRET} secret yet`));
		}
		try {
			const r = await doFetch(`${baseUrl.replace(/\/+$/, "")}/_emdash/api/content/posts?limit=1`, {
				headers: { authorization: `Bearer ${token}` },
				signal: AbortSignal.timeout(deps.timeoutMs ?? 5_000),
			});
			await r.body?.cancel();
			if (r.ok) return c.json(res("connected", null));
			if (r.status === 401 || r.status === 403) return c.json(res("unreachable", `the store refused the site's token (${r.status})`));
			return c.json(res("unreachable", `the store answered ${r.status}`));
		} catch (err) {
			return c.json(res("unreachable", `the store did not answer: ${(err as Error).message}`));
		}
	});
}
