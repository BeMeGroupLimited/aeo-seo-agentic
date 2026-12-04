// Headless bootstrap for the spike. EmDash's production setup is passkey-only
// and its token API mints tokens only for the calling Admin (emdash#2358), so
// test users and tokens are written straight into each site's own database.
// Table and column names are from emdash@1.7.0 migrations 008_auth.ts and
// 016_api_tokens.ts; the token format is packages/auth/src/tokens.ts.
import { createHash, randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";

import pg from "pg";

import { POSTGRES, SPIKE_ENV_FILE, type SiteTokens, type SpikeSite } from "./spike-config.js";

const ROLE_AUTHOR = 30;
const ROLE_ADMIN = 50;
const ALL_SCOPES = [
	"content:read",
	"content:write",
	"media:read",
	"media:write",
	"schema:read",
	"schema:write",
	"settings:read",
	"settings:manage",
	"admin",
];
const AUTHOR_SCOPES = ["content:read", "content:write", "media:read", "media:write"];

export function readSpikeEnv(): Record<string, string> {
	let text: string;
	try {
		text = readFileSync(SPIKE_ENV_FILE, "utf8");
	} catch {
		throw new Error("infra/spike/.env is missing: run `pnpm spike:up` first");
	}
	const env: Record<string, string> = {};
	for (const line of text.split("\n")) {
		const match = /^\s*([A-Z0-9_]+)=(.*)$/.exec(line);
		if (match) env[match[1]] = match[2].trim();
	}
	return env;
}

const CROCKFORD = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";

/** A ULID (EmDash ids are ULIDs). */
function ulid(): string {
	let time = Date.now();
	let head = "";
	for (let i = 0; i < 10; i++) {
		head = CROCKFORD[time % 32] + head;
		time = Math.floor(time / 32);
	}
	const bytes = randomBytes(16);
	let tail = "";
	for (const byte of bytes) tail += CROCKFORD[byte % 32];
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
 * Bootstrap one site: wait until its first request has run EmDash's migrations
 * and auto-seed (the posts collection exists), then upsert an Admin and an
 * Author user, replace the spike's tokens, and set the site URL and setup flag.
 */
export async function bootstrapSite(site: SpikeSite, env: Record<string, string>): Promise<SiteTokens> {
	// The first request to a fresh site applies migrations and the seed.
	await waitFor(`${site.clientUrl}/blog/ to answer 200`, async () => {
		const response = await fetch(`${site.clientUrl}/blog/`);
		return response.ok ? true : undefined;
	});

	const password = env[site.db.passwordEnv];
	if (!password) throw new Error(`${site.db.passwordEnv} is missing from infra/spike/.env`);
	const client = new pg.Client({
		host: POSTGRES.host,
		port: POSTGRES.port,
		user: site.db.user,
		password,
		database: site.db.database,
	});
	await client.connect();
	try {
		await waitFor(`site ${site.key}: posts collection seeded`, async () => {
			const { rowCount } = await client.query(
				"SELECT 1 FROM _emdash_collections WHERE slug = 'posts'",
			);
			return rowCount ? true : undefined;
		});

		await client.query("BEGIN");
		const upsertUser = async (email: string, name: string, role: number): Promise<string> => {
			const { rows } = await client.query<{ id: string }>(
				`INSERT INTO users (id, email, name, role, email_verified)
				 VALUES ($1, $2, $3, $4, 1)
				 ON CONFLICT (email) DO UPDATE SET role = EXCLUDED.role, name = EXCLUDED.name
				 RETURNING id`,
				[ulid(), email, name, role],
			);
			return rows[0].id;
		};
		const adminId = await upsertUser("spike-admin@example.test", "Spike Admin", ROLE_ADMIN);
		const authorId = await upsertUser("agent-author@example.test", "Agent Author", ROLE_AUTHOR);

		await client.query("DELETE FROM _emdash_api_tokens WHERE name LIKE 'spike-%'");
		const insertToken = async (name: string, userId: string, scopes: string[]): Promise<string> => {
			const token = mintToken();
			await client.query(
				`INSERT INTO _emdash_api_tokens (id, name, token_hash, prefix, user_id, scopes)
				 VALUES ($1, $2, $3, $4, $5, $6)`,
				[ulid(), name, token.hash, token.prefix, userId, JSON.stringify(scopes)],
			);
			return token.raw;
		};
		const tokens: SiteTokens = {
			admin: await insertToken("spike-admin", adminId, ALL_SCOPES),
			author: await insertToken("spike-author", authorId, AUTHOR_SCOPES),
			authorAllScopes: await insertToken("spike-author-all-scopes", authorId, ALL_SCOPES),
		};

		const setOption = (name: string, value: unknown) =>
			client.query(
				`INSERT INTO options (name, value) VALUES ($1, $2)
				 ON CONFLICT (name) DO UPDATE SET value = EXCLUDED.value`,
				[name, JSON.stringify(value)],
			);
		// Keep the stored Site URL equal to EMDASH_SITE_URL: EmDash's sitemap prefers it.
		await setOption("site:url", site.origin);
		await setOption("site:title", `Site ${site.key.toUpperCase()}`);
		await setOption("emdash:setup_complete", true);
		await client.query("COMMIT");
		return tokens;
	} catch (error) {
		await client.query("ROLLBACK").catch(() => {});
		throw error;
	} finally {
		await client.end();
	}
}
