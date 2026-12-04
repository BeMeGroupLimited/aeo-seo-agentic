/**
 * The EmDash ContentStore adapter against a real EmDash (store contract seam).
 * Opt-in: needs the M0 spike stack (`pnpm spike:up`) or a copy of it.
 *
 *   EMDASH_CONTRACT=1 pnpm --filter engine test test/emdash-store.test.ts
 *
 * Settings (defaults match `pnpm spike:up`):
 *   EMDASH_CONTRACT_ENV_FILE   spike .env with the site DB passwords (infra/spike/.env)
 *   EMDASH_CONTRACT_PG_PORT    spike Postgres on 127.0.0.1 (15432)
 *   EMDASH_CONTRACT_API        engine-internal listener (http://127.0.0.1:18088)
 *   EMDASH_CONTRACT_CLIENT_A/B client proxies, used to warm the sites (18081/18082)
 * Tokens are minted by SQL for each run (as tests/e2e/bootstrap.ts does) and
 * kept in memory only.
 */
import { DraftSchema, SiteProfileSchema, type Site } from "@aeo/contracts";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { describe, expect, it } from "vitest";
import type { ContentStore } from "../src/stores/content-store.ts";
import { createEmDashStore } from "../src/stores/emdash/index.ts";
import { defineContentStoreContract } from "./contracts/content-store.contract.ts";
import { sampleDraft } from "./fixtures.ts";

const enabled = process.env.EMDASH_CONTRACT === "1";
const here = path.dirname(fileURLToPath(import.meta.url));
const ENV_FILE = process.env.EMDASH_CONTRACT_ENV_FILE ?? path.resolve(here, "../../../infra/spike/.env");
const PG_PORT = Number(process.env.EMDASH_CONTRACT_PG_PORT ?? 15432);
const API = process.env.EMDASH_CONTRACT_API ?? "http://127.0.0.1:18088";
const CLIENT = { a: process.env.EMDASH_CONTRACT_CLIENT_A ?? "http://127.0.0.1:18081", b: process.env.EMDASH_CONTRACT_CLIENT_B ?? "http://127.0.0.1:18082" };

type Key = "a" | "b";
const ROLE_AUTHOR = 30;
const ROLE_ADMIN = 50;
const AUTHOR_SCOPES = ["content:read", "content:write", "media:read", "media:write"];
const ADMIN_SCOPES = [...AUTHOR_SCOPES, "schema:read", "schema:write", "settings:read", "settings:manage", "admin"];

function ulid(): string {
	const A = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
	let time = Date.now();
	let head = "";
	for (let i = 0; i < 10; i++) {
		head = A[time % 32] + head;
		time = Math.floor(time / 32);
	}
	return head + [...randomBytes(16)].map((b) => A[b % 32]).join("");
}

async function mintTokens(key: Key): Promise<{ author: string; admin: string }> {
	const env = Object.fromEntries(
		readFileSync(ENV_FILE, "utf8")
			.split("\n")
			.flatMap((l) => {
				const m = /^\s*([A-Z0-9_]+)=(.*)$/.exec(l);
				return m ? [[m[1]!, m[2]!.trim()]] : [];
			}),
	);
	for (let i = 0; i < 60 && !(await fetch(`${CLIENT[key]}/blog/`).then((r) => r.ok, () => false)); i++) await new Promise((r) => setTimeout(r, 1000));
	const client = new pg.Client({ host: "127.0.0.1", port: PG_PORT, user: `site_${key}`, database: `site_${key}`, password: env[`SITE_${key.toUpperCase()}_DB_PASSWORD`] });
	await client.connect();
	try {
		const user = async (email: string, role: number) =>
			(
				await client.query<{ id: string }>(
					`INSERT INTO users (id, email, name, role, email_verified) VALUES ($1, $2, $3, $4, 1)
					 ON CONFLICT (email) DO UPDATE SET role = EXCLUDED.role RETURNING id`,
					[ulid(), email, email, role],
				)
			).rows[0]!.id;
		const token = async (name: string, userId: string, scopes: string[]) => {
			const raw = `ec_pat_${randomBytes(32).toString("base64url")}`;
			await client.query(`INSERT INTO _emdash_api_tokens (id, name, token_hash, prefix, user_id, scopes) VALUES ($1, $2, $3, $4, $5, $6)`, [
				ulid(),
				name,
				createHash("sha256").update(raw, "utf8").digest("base64url"),
				raw.slice(0, 11),
				userId,
				JSON.stringify(scopes),
			]);
			return raw;
		};
		await client.query("DELETE FROM _emdash_api_tokens WHERE name LIKE 'engine-contract-%'");
		await client.query(`INSERT INTO options (name, value) VALUES ('emdash:setup_complete', 'true') ON CONFLICT (name) DO UPDATE SET value = EXCLUDED.value`);
		return {
			author: await token("engine-contract-author", await user("engine-author@example.test", ROLE_AUTHOR), AUTHOR_SCOPES),
			admin: await token("engine-contract-admin", await user("engine-admin@example.test", ROLE_ADMIN), ADMIN_SCOPES),
		};
	} finally {
		await client.end();
	}
}

const site = (key: Key): Site => ({
	id: randomUUID(),
	slug: `client-${key}`,
	profile: SiteProfileSchema.parse({ name: `Client ${key}`, domain: `client-${key}.example`, store: { kind: "emdash", baseUrl: `${API}/s/${key}` } }),
	createdAt: new Date().toISOString(),
	updatedAt: new Date().toISOString(),
});

async function adminApi(key: Key, admin: string, method: string, p: string) {
	const res = await fetch(`${API}/s/${key}/_emdash/api${p}`, { method, headers: { authorization: `Bearer ${admin}` } });
	return { status: res.status, json: (await res.json().catch(() => null)) as any };
}

/** Delete every post (any status), so each contract test starts from an empty site. */
async function purge(key: Key, admin: string) {
	for (;;) {
		const { json } = await adminApi(key, admin, "GET", "/content/posts?limit=100");
		const items: { id: string }[] = json?.data?.items ?? [];
		if (items.length === 0) break;
		for (const it of items) {
			await adminApi(key, admin, "DELETE", `/content/posts/${it.id}`);
			await adminApi(key, admin, "DELETE", `/content/posts/${it.id}/permanent`);
		}
	}
}

let tokens: Promise<Record<Key, { author: string; admin: string }>> | null = null;
const getTokens = () => (tokens ??= Promise.all([mintTokens("a"), mintTokens("b")]).then(([a, b]) => ({ a, b })));

if (enabled) {
	defineContentStoreContract("EmDash (real container)", async () => {
		const t = await getTokens();
		await purge("a", t.a.admin);
		await purge("b", t.b.admin);
		const a = site("a");
		const b = site("b");
		// One adapter per site, as the store resolver builds it from that site's own secrets.
		const stores: Record<string, ContentStore> = { [a.id]: createEmDashStore({ token: async () => t.a.author }), [b.id]: createEmDashStore({ token: async () => t.b.author }) };
		const store: ContentStore = {
			upsert: (s, d) => stores[s.id]!.upsert(s, d),
			unpublish: (s, id) => stores[s.id]!.unpublish(s, id),
			list: (s, since) => stores[s.id]!.list(s, since),
		};
		return { store, site: a, otherSite: b, tick: () => new Promise((r) => setTimeout(r, 1100)) };
	});

	describe("EmDash adapter: least privilege and rendering", () => {
		it("site A's Author token cannot write to site B", async () => {
			const t = await getTokens();
			const wrong = createEmDashStore({ token: async () => t.a.author });
			await expect(wrong.upsert(site("b"), DraftSchema.parse(sampleDraft(`wrong-token-${randomUUID().slice(0, 6)}`)))).rejects.toMatchObject({ code: "store_forbidden" });
		});

		it("a published post is served through the client proxy with the answer, FAQ and links", async () => {
			const t = await getTokens();
			const store = createEmDashStore({ token: async () => t.a.author });
			const slug = `rendered-${randomUUID().slice(0, 8)}`;
			const d = DraftSchema.parse({
				...sampleDraft(slug, "Rendered post"),
				faq: [{ question: "Is it server-rendered?", answer: "Yes, readable without JavaScript." }],
				links: { internal: [{ href: "https://client-a.example/signup", anchor: "Sign up today" }], outbound: [] },
			});
			const { url } = await store.upsert(site("a"), d);
			expect(url).toBe(`https://client-a.example/blog/${slug}`);
			const page = await fetch(`${CLIENT.a}/blog/${slug}`);
			expect(page.status).toBe(200);
			const html = await page.text();
			expect(html).toContain("Rendered post");
			expect(html).toContain(d.answer);
			expect(html).toContain("Is it server-rendered?");
			expect(html).toContain('href="https://client-a.example/signup"');
			expect(html).toContain(`<link rel="canonical" href="${url}"`);
		});
	});
} else {
	describe.skip("EmDash ContentStore contract (set EMDASH_CONTRACT=1 with the spike stack up)", () => {
		it("runs against a real EmDash", () => {});
	});
}
