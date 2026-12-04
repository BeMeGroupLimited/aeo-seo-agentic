// Where the M0 spike stack listens on the test machine (see infra/spike/compose.yaml).
// Each client domain is a host port on the stand-in client proxy, so plain fetch
// works without a Host header. Origins are reserved example names, never real hosts.

export type SiteKey = "a" | "b";

export interface SpikeSite {
	key: SiteKey;
	/** The client's public origin from the site profile (EMDASH_SITE_URL). */
	origin: string;
	/** The client proxy on this machine that stands in for `origin`. */
	clientUrl: string;
	/** The site's EmDash REST API via the engine's internal listener. */
	apiBase: string;
	/** The site's own database and owning role. */
	db: { database: string; user: string; passwordEnv: string };
}

const host = process.env.SPIKE_HOST ?? "127.0.0.1";

export const SITES: Record<SiteKey, SpikeSite> = {
	a: {
		key: "a",
		origin: "https://client-a.example",
		clientUrl: `http://${host}:18081`,
		apiBase: `http://${host}:18088/s/a/_emdash/api`,
		db: { database: "site_a", user: "site_a", passwordEnv: "SITE_A_DB_PASSWORD" },
	},
	b: {
		key: "b",
		origin: "https://client-b.example",
		clientUrl: `http://${host}:18082`,
		apiBase: `http://${host}:18088/s/b/_emdash/api`,
		db: { database: "site_b", user: "site_b", passwordEnv: "SITE_B_DB_PASSWORD" },
	},
};

export const POSTGRES = { host, port: 15432 };

/** Path of the git-ignored env file written by `pnpm spike:up`. */
export const SPIKE_ENV_FILE = new URL("../../infra/spike/.env", import.meta.url);

/** Tokens minted for one site by the bootstrap. Raw values live only in memory. */
export interface SiteTokens {
	/** Admin user, all scopes. Used for positive controls only. */
	admin: string;
	/** Author user (role 30), content scopes only: the agent's token. */
	author: string;
	/** Author user with every scope, so any 403 is the role check, not the scope check. */
	authorAllScopes: string;
}

declare module "vitest" {
	interface ProvidedContext {
		spikeTokens: Record<SiteKey, SiteTokens>;
	}
}
