// The demo sites (infra/demo/compose.yaml) and their headless bootstrap, shared
// by scripts/seed-demo-posts.ts and tests/e2e/site-template.e2e.test.ts.
//
// EmDash's production setup is passkey-only and its token API mints tokens only
// for the calling Admin (emdash#2358), so, as in the M0 spike, the Author user
// and its token are written straight into each site's own database. Table and
// column names are from emdash@1.7.0 (migrations 008_auth.ts, 016_api_tokens.ts);
// the token format is packages/auth/src/tokens.ts. Raw tokens live in memory
// only and are never written to disk.
import { createHash, randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";

import pg from "pg";

export type DemoSiteKey = "beme" | "b";

export interface DemoSite {
	key: DemoSiteKey;
	/** The client's public origin (EMDASH_SITE_URL, the profile's domain). */
	origin: string;
	/** The client stand-in proxy on this machine that stands in for `origin`. */
	clientUrl: string;
	/** The site's EmDash REST API via the engine's internal listener. */
	apiBase: string;
	db: { database: string; user: string; passwordEnv: string };
	title: string;
}

const host = process.env.DEMO_HOST ?? "127.0.0.1";

export const DEMO_SITES: Record<DemoSiteKey, DemoSite> = {
	beme: {
		key: "beme",
		origin: "https://bemeapp.ai",
		clientUrl: `http://${host}:18200`,
		apiBase: `http://${host}:18210/s/beme/_emdash/api`,
		db: { database: "site_beme", user: "site_beme", passwordEnv: "SITE_BEME_DB_PASSWORD" },
		title: "BeMe",
	},
	b: {
		key: "b",
		origin: "https://client-b.example",
		clientUrl: `http://${host}:18201`,
		apiBase: `http://${host}:18210/s/b/_emdash/api`,
		db: { database: "site_b", user: "site_b", passwordEnv: "SITE_B_DB_PASSWORD" },
		title: "Northwind Ledger",
	},
};

export const DEMO_POSTGRES = { host, port: 18215 };
export const DEMO_ENV_FILE = new URL("../.env", import.meta.url);
/** The stand-in profile endpoint's copy of site B's profile (SITE_PROFILE_URL). */
export const SITE_B_LIVE_PROFILE = new URL("../.runtime/profiles/b.json", import.meta.url);

const ROLE_AUTHOR = 30;
const AUTHOR_SCOPES = ["content:read", "content:write", "media:read", "media:write"];
const CROCKFORD = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";

export function readDemoEnv(): Record<string, string> {
	let text: string;
	try {
		text = readFileSync(DEMO_ENV_FILE, "utf8");
	} catch {
		throw new Error("infra/demo/.env is missing: run `pnpm demo:up` first");
	}
	const env: Record<string, string> = {};
	for (const line of text.split("\n")) {
		const match = /^\s*([A-Z0-9_]+)=(.*)$/.exec(line);
		if (match) env[match[1]] = match[2].trim();
	}
	return env;
}

function ulid(): string {
	let time = Date.now();
	let head = "";
	for (let i = 0; i < 10; i++) {
		head = CROCKFORD[time % 32] + head;
		time = Math.floor(time / 32);
	}
	let tail = "";
	for (const byte of randomBytes(16)) tail += CROCKFORD[byte % 32];
	return head + tail;
}

/** `ec_pat_` + base64url(32 random bytes); stored as base64url(SHA-256(raw)). */
function mintToken(): { raw: string; hash: string; prefix: string } {
	const raw = `ec_pat_${randomBytes(32).toString("base64url")}`;
	const hash = createHash("sha256").update(raw, "utf8").digest("base64url");
	return { raw, hash, prefix: raw.slice(0, "ec_pat_".length + 4) };
}

async function waitFor<T>(what: string, probe: () => Promise<T | undefined>, timeoutMs = 120_000): Promise<T> {
	const deadline = Date.now() + timeoutMs;
	let lastError: unknown;
	while (Date.now() < deadline) {
		try {
			const value = await probe();
			if (value !== undefined) return value;
		} catch (error) {
			lastError = error;
		}
		await new Promise((resolve) => setTimeout(resolve, 1_000));
	}
	throw new Error(`Timed out waiting for ${what}`, { cause: lastError });
}

/**
 * Bootstrap one site and return a fresh Author token: wait until the first
 * request has run EmDash's migrations and seed, upsert the agent's Author user,
 * replace its demo token, and keep the stored site URL and title in step with
 * the site config.
 */
export async function bootstrapAuthor(site: DemoSite, env: Record<string, string>): Promise<string> {
	await waitFor(`${site.clientUrl}/blog/ to answer 200`, async () => {
		const response = await fetch(`${site.clientUrl}/blog/`);
		return response.ok ? true : undefined;
	});
	const password = env[site.db.passwordEnv];
	if (!password) throw new Error(`${site.db.passwordEnv} is missing from infra/demo/.env`);
	const client = new pg.Client({
		host: DEMO_POSTGRES.host,
		port: DEMO_POSTGRES.port,
		user: site.db.user,
		password,
		database: site.db.database,
	});
	await client.connect();
	try {
		await waitFor(`site ${site.key}: posts collection seeded`, async () => {
			const { rowCount } = await client.query("SELECT 1 FROM _emdash_collections WHERE slug = 'posts'");
			return rowCount ? true : undefined;
		});
		await client.query("BEGIN");
		const { rows } = await client.query<{ id: string }>(
			`INSERT INTO users (id, email, name, role, email_verified)
			 VALUES ($1, $2, $3, $4, 1)
			 ON CONFLICT (email) DO UPDATE SET role = EXCLUDED.role, name = EXCLUDED.name
			 RETURNING id`,
			[ulid(), "agent-author@example.test", "Agent Author", ROLE_AUTHOR],
		);
		await client.query("DELETE FROM _emdash_api_tokens WHERE name = 'demo-author'");
		const token = mintToken();
		await client.query(
			`INSERT INTO _emdash_api_tokens (id, name, token_hash, prefix, user_id, scopes)
			 VALUES ($1, $2, $3, $4, $5, $6)`,
			[ulid(), "demo-author", token.hash, token.prefix, rows[0].id, JSON.stringify(AUTHOR_SCOPES)],
		);
		const setOption = (name: string, value: unknown) =>
			client.query(
				`INSERT INTO options (name, value) VALUES ($1, $2)
				 ON CONFLICT (name) DO UPDATE SET value = EXCLUDED.value`,
				[name, JSON.stringify(value)],
			);
		// EmDash's sitemap prefers the stored site URL: keep it equal to EMDASH_SITE_URL.
		await setOption("site:url", site.origin);
		await setOption("site:title", site.title);
		await setOption("emdash:setup_complete", true);
		await client.query("COMMIT");
		return token.raw;
	} catch (error) {
		await client.query("ROLLBACK").catch(() => {});
		throw error;
	} finally {
		await client.end();
	}
}

export interface ApiResult {
	status: number;
	json: any;
}

export async function api(site: DemoSite, token: string, method: string, path: string, body?: unknown): Promise<ApiResult> {
	const response = await fetch(`${site.apiBase}${path}`, {
		method,
		headers: {
			Authorization: `Bearer ${token}`,
			...(body === undefined ? {} : { "Content-Type": "application/json" }),
		},
		body: body === undefined ? undefined : JSON.stringify(body),
	});
	const text = await response.text();
	let json: unknown = text;
	try {
		json = JSON.parse(text);
	} catch {
		// Non-JSON body (for example a proxy 404); keep the text.
	}
	return { status: response.status, json };
}

/**
 * Create or update a post by slug and publish it, as the engine's EmDash
 * ContentStore adapter will. Returns the post id.
 */
export async function upsertPublished(
	site: DemoSite,
	token: string,
	post: { slug: string; data: Record<string, unknown>; seo?: Record<string, unknown> },
): Promise<string> {
	const existing = await api(site, token, "GET", `/content/posts/${encodeURIComponent(post.slug)}`);
	let id: string;
	if (existing.status === 200) {
		id = existing.json.data.item.id;
		const updated = await api(site, token, "PUT", `/content/posts/${id}`, { data: post.data, seo: post.seo });
		if (updated.status !== 200) throw new Error(`update ${post.slug}: ${updated.status} ${JSON.stringify(updated.json)}`);
	} else {
		const created = await api(site, token, "POST", "/content/posts", { slug: post.slug, data: post.data, seo: post.seo });
		if (created.status !== 201) throw new Error(`create ${post.slug}: ${created.status} ${JSON.stringify(created.json)}`);
		id = created.json.data.item.id;
	}
	const published = await api(site, token, "POST", `/content/posts/${id}/publish`);
	if (published.status !== 200) throw new Error(`publish ${post.slug}: ${published.status} ${JSON.stringify(published.json)}`);
	return id;
}
