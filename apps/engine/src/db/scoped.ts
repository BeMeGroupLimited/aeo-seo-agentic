/**
 * The data-access layer. Modules get a `Database` and reach site-owned tables
 * only through `forSite(siteId)`: every repository method adds the
 * `site_id = $siteId` condition itself, so a query without a site scope cannot
 * be written outside `src/db/`.
 */
import type pg from "pg";
import { sql } from "drizzle-orm";
import { createDrizzle, type Executor } from "./client.ts";
import { alertsRepo, auditRepo } from "./repos/audit.ts";
import { keywordsRepo } from "./repos/keywords.ts";
import { brandPackRepo, checksRepo, citationsRepo, kbChunksRepo, metricsRepo } from "./repos/knowledge.ts";
import { operatorsRepo, sessionsRepo } from "./repos/operators.ts";
import { postsRepo } from "./repos/posts.ts";
import { runsRepo } from "./repos/runs.ts";
import { secretsRepo } from "./repos/secrets.ts";
import { siteRegistry, siteRepo } from "./repos/site.ts";

function scope(ex: Executor, siteId: string) {
	return {
		siteId,
		site: siteRepo(ex, siteId),
		posts: postsRepo(ex, siteId),
		runs: runsRepo(ex, siteId),
		audit: auditRepo(ex, siteId),
		alerts: alertsRepo(ex, siteId),
		secrets: secretsRepo(ex, siteId),
		kbChunks: kbChunksRepo(ex, siteId),
		brandPack: brandPackRepo(ex, siteId),
		keywords: keywordsRepo(ex, siteId),
		checks: checksRepo(ex, siteId),
		metrics: metricsRepo(ex, siteId),
		citations: citationsRepo(ex, siteId),
	};
}

export type SiteScope = ReturnType<typeof scope> & {
	/** Run `fn` in one database transaction, still scoped to this site. */
	transaction<T>(fn: (tx: SiteScope) => Promise<T>): Promise<T>;
};

function scopeWithTx(ex: Executor, siteId: string): SiteScope {
	return {
		...scope(ex, siteId),
		transaction: (fn) => ex.transaction((tx) => fn(scopeWithTx(tx, siteId))),
	};
}

export interface Database {
	forSite(siteId: string): SiteScope;
	/** The tenant root: list, find and create sites. */
	sites: ReturnType<typeof siteRegistry>;
	operators: ReturnType<typeof operatorsRepo>;
	sessions: ReturnType<typeof sessionsRepo>;
	ping(): Promise<boolean>;
	close(): Promise<void>;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function createDatabase(pool: pg.Pool): Database {
	const db = createDrizzle(pool);
	return {
		forSite(siteId) {
			if (!UUID.test(siteId)) throw new TypeError("forSite needs a site id (uuid)");
			return scopeWithTx(db, siteId);
		},
		sites: siteRegistry(db),
		operators: operatorsRepo(db),
		sessions: sessionsRepo(db),
		async ping() {
			try {
				await db.execute(sql`select 1`);
				return true;
			} catch {
				return false;
			}
		},
		close: () => pool.end(),
	};
}
