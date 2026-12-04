// The MVP stack's host CLI (run through the pnpm scripts in package.json):
//
//   operator                       create the local operator once, print sign-in help
//   code                           print the operator's current TOTP code (local only)
//   otpauth                        print the operator's otpauth URI again, to re-add it to an authenticator app (secret)
//   admin                          run a second API on 127.0.0.1:18301 with one-click dev login
//   status                         sites, their store status and URLs
//   provision <site> [--port N]    give a site its EmDash: database + role, container,
//                                  client stand-in, Author token, store URL (idempotent)
//   deprovision <site> [--purge]   reverse it; data is kept unless --purge
//   seed-beme                      create BeMe's site from apps/site/profiles/beme.json, provision it, leave it paused
//   render                         rewrite the generated compose/Caddy files from the registry
//
// <site> is a site id, slug or domain. Adding a site is data only: create it
// in the admin (or API), then `pnpm site:provision <domain>`.
//
// Generated, git-ignored state lives in infra/mvp/.runtime/: sites.json (the
// registry, including each site database's password; mode 600),
// sites.compose.yaml, client.Caddyfile and client-assets/<slug>/. Raw EmDash
// tokens are never written to disk: they go straight into the engine's
// encrypted per-site secrets.
import { spawn, spawnSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { chmodSync, cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import pg from "pg";

import { SiteProfileSchema, toReaderProfile, type Site, type SiteProfileInput } from "../../../packages/contracts/src/index.ts";
import { createAuth } from "../../../apps/engine/src/auth/index.ts";
import { systemClock } from "../../../apps/engine/src/clock.ts";
import { siteProfileToken } from "../../../apps/engine/src/http/internal.ts";
import { createPool } from "../../../apps/engine/src/db/pool.ts";
import { createDatabase, type Database } from "../../../apps/engine/src/db/scoped.ts";
import type { JobQueue } from "../../../apps/engine/src/jobs/queue.ts";
import { createSecrets } from "../../../apps/engine/src/secrets/index.ts";
import { createEnvelope, parseKeyring } from "../../../apps/engine/src/secrets/envelope.ts";
import { createSitesService } from "../../../apps/engine/src/sites/index.ts";
import { EMDASH_TOKEN_SECRET } from "../../../apps/engine/src/stores/emdash/index.ts";

const MVP_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const REPO_DIR = path.resolve(MVP_DIR, "../..");
const RUNTIME = path.join(MVP_DIR, ".runtime");
const REGISTRY = path.join(RUNTIME, "sites.json");

export const PORTS = {
	api: 18300,
	devApi: 18301,
	edgePublic: 18302,
	edgeInternal: 18303,
	postgres: 18304,
	redis: 18305,
	clientFirst: 18310,
	clientLast: 18329,
} as const;
const HOST = "127.0.0.1";
/** The site image's Astro base; a site's profile path must match it. */
const SITE_PATH = "/blog";
/** How often a site re-reads its live profile from the engine (seconds). */
const PROFILE_TTL_SECONDS = 5;
const AUTHOR_TOKEN_NAME = "engine-author";

// --- env and registry

export function readEnv(): Record<string, string> {
	const file = path.join(MVP_DIR, ".env");
	if (!existsSync(file)) throw new Error("infra/mvp/.env is missing: run `pnpm mvp:up` first");
	const env: Record<string, string> = {};
	for (const line of readFileSync(file, "utf8").split("\n")) {
		const m = /^\s*([A-Z0-9_]+)=(.*)$/.exec(line);
		if (m) env[m[1]!] = m[2]!.trim();
	}
	return env;
}

export function pgUrl(env: Record<string, string>, database = "aeo"): string {
	return `postgres://postgres:${encodeURIComponent(env.POSTGRES_PASSWORD!)}@${HOST}:${PORTS.postgres}/${database}`;
}

interface RegistryEntry {
	siteId: string;
	domain: string;
	port: number;
	dbName: string;
	dbRole: string;
	dbPassword: string;
}
type Registry = { sites: Record<string, RegistryEntry> };

function loadRegistry(): Registry {
	if (!existsSync(REGISTRY)) return { sites: {} };
	return JSON.parse(readFileSync(REGISTRY, "utf8")) as Registry;
}

function saveRegistry(reg: Registry) {
	mkdirSync(RUNTIME, { recursive: true });
	writeFileSync(REGISTRY, `${JSON.stringify(reg, null, "\t")}\n`, { mode: 0o600 });
	chmodSync(REGISTRY, 0o600);
}

// --- engine access from the host

/** A queue that only remembers nothing: the worker re-syncs schedules from the database every 5 minutes. */
const noQueue: JobQueue = { enqueue: async () => {}, syncSchedules: async () => {}, close: async () => {} };

export async function engine(env = readEnv()) {
	const pool = createPool(pgUrl(env), 2);
	const db = createDatabase(pool);
	const envelope = createEnvelope(parseKeyring(env.ENGINE_MASTER_KEYS!));
	const secrets = createSecrets({ db, envelope });
	const sites = createSitesService({ db, queue: noQueue });
	return { env, db, secrets, sites, envelope, close: () => db.close() };
}

export async function findSite(db: Database, ref: string): Promise<Site> {
	const all = await db.sites.list();
	const site = all.find((s) => s.id === ref || s.slug === ref || s.profile.domain === ref.toLowerCase());
	if (!site) throw new Error(`no site "${ref}" (sites: ${all.map((s) => `${s.slug} ${s.profile.domain}`).join(", ") || "none"})`);
	return site;
}

// --- compose

function compose(args: string[], opts: { quiet?: boolean } = {}) {
	const r = spawnSync("sh", [path.join(MVP_DIR, "scripts/compose.sh"), ...args], { stdio: opts.quiet ? "pipe" : "inherit", encoding: "utf8" });
	if (r.status !== 0) throw new Error(`compose ${args.join(" ")} failed${opts.quiet ? `: ${r.stderr}` : ""}`);
	return r.stdout ?? "";
}

// --- generated files

/** A YAML double-quoted scalar (JSON strings are valid YAML) with `$` escaped for compose interpolation. */
const yamlValue = (v: string | number) => JSON.stringify(String(v)).replaceAll("$", "$$$$");

async function render(db: Database, env: Record<string, string>) {
	const reg = loadRegistry();
	const template = readFileSync(path.join(MVP_DIR, "templates/site-service.yaml"), "utf8")
		.split("\n")
		.filter((l) => !l.startsWith("#"))
		.join("\n");
	const services: string[] = [];
	const ports: string[] = [];
	const listeners: string[] = [];
	for (const [slug, e] of Object.entries(reg.sites).sort(([a], [b]) => a.localeCompare(b))) {
		const site = await db.sites.find(e.siteId);
		if (!site) {
			console.warn(`registry: site ${slug} (${e.siteId}) is gone from the engine; skipped`);
			continue;
		}
		const values: Record<string, string | number> = {
			slug,
			dbRole: e.dbRole,
			dbName: e.dbName,
			dbPassword: e.dbPassword,
			origin: `https://${site.profile.domain}`,
			profileJson: JSON.stringify(toReaderProfile(site.profile)),
			profileUrl: `http://engine-api:18100/internal/sites/${site.id}/site-profile`,
			profileToken: siteProfileToken(env.ENGINE_INTERNAL_KEY!, site.id),
			profileTtl: PROFILE_TTL_SECONDS,
		};
		services.push(template.replace(/\{\{(\w+)\}\}/g, (_m, k: string) => (k === "slug" ? slug : yamlValue(values[k]!))).trimEnd());
		ports.push(`      - "${HOST}:${e.port}:${e.port}"`);
		listeners.push(clientListener(slug, site, e.port));
	}
	mkdirSync(path.join(RUNTIME, "client-assets"), { recursive: true });
	const compose = [
		"# Generated by `pnpm site:provision` from templates/site-service.yaml. Git-ignored; holds local secrets.",
		"services:",
		"  client-proxy:",
		ports.length ? `    ports: !override\n${ports.join("\n")}` : "    ports: !reset []",
		...services,
		"",
	].join("\n");
	writeFileSync(path.join(RUNTIME, "sites.compose.yaml"), compose, { mode: 0o600 });
	chmodSync(path.join(RUNTIME, "sites.compose.yaml"), 0o600);
	const caddy = [
		"# Generated by `pnpm site:provision`: one listener per client stand-in.",
		"{",
		"\tadmin off",
		"\tauto_https off",
		"\tservers {",
		"\t\ttrusted_proxies static 0.0.0.0/0 ::/0",
		"\t}",
		"}",
		...(listeners.length ? listeners : [':9999 {\n\trespond "No client sites provisioned yet." 404\n}']),
		"",
	].join("\n");
	writeFileSync(path.join(RUNTIME, "client.Caddyfile"), caddy);
}

/**
 * The client stand-in for one site: its own app is a placeholder, except the
 * one hookup rewrite of the site path to the engine edge, a robots.txt that
 * lets search and AI crawlers in, and any of the client's own public files
 * copied into .runtime/client-assets/<slug>/ (logo, fonts).
 */
function clientListener(slug: string, site: Site, port: number): string {
	const { domain, path: sitePath } = site.profile;
	const robots = [
		"User-agent: *",
		"Allow: /",
		"",
		"User-agent: GPTBot",
		"Allow: /",
		"",
		"User-agent: ClaudeBot",
		"Allow: /",
		"",
		"User-agent: PerplexityBot",
		"Allow: /",
		"",
		`Sitemap: https://${domain}${sitePath}/sitemap.xml`,
	].join("\n");
	return `
# ${domain} (site ${slug}): stands in for https://${domain}
:${port} {
	@blog path ${sitePath} ${sitePath}/*
	handle @blog {
		rewrite * /s/${slug}{uri}
		reverse_proxy engine-edge:8000
	}
	handle /robots.txt {
		header Content-Type "text/plain; charset=utf-8"
		respond <<ROBOTS
			${robots.split("\n").join("\n\t\t\t")}
			ROBOTS 200
	}
	@asset {
		not path /
		file {
			root /srv/client-assets/${slug}
		}
	}
	handle @asset {
		root * /srv/client-assets/${slug}
		file_server
	}
	handle {
		header Content-Type "text/plain; charset=utf-8"
		respond "${domain} stand-in: the client's own app is served here. Only ${sitePath} is the engine." 200
	}
}`;
}

// --- EmDash bootstrap (as tests/e2e/bootstrap.ts: EmDash mints tokens only for the calling Admin, emdash#2358)

const CROCKFORD = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
function ulid(): string {
	let time = Date.now();
	let head = "";
	for (let i = 0; i < 10; i++) {
		head = CROCKFORD[time % 32] + head;
		time = Math.floor(time / 32);
	}
	return head + [...randomBytes(16)].map((b) => CROCKFORD[b % 32]).join("");
}

async function waitFor<T>(what: string, probe: () => Promise<T | undefined>, timeoutMs = 180_000): Promise<T> {
	const deadline = Date.now() + timeoutMs;
	let last: unknown;
	while (Date.now() < deadline) {
		try {
			const v = await probe();
			if (v !== undefined) return v;
		} catch (err) {
			last = err;
		}
		await new Promise((r) => setTimeout(r, 1000));
	}
	throw new Error(`timed out waiting for ${what}`, { cause: last });
}

/** Write the engine's Author user and a fresh Author token into the site's own database; returns the raw token. */
async function mintAuthorToken(env: Record<string, string>, e: RegistryEntry, site: Site): Promise<string> {
	const client = new pg.Client({ connectionString: pgUrl(env, e.dbName) });
	await client.connect();
	try {
		await waitFor(`${site.slug}: EmDash posts collection`, async () => ((await client.query("SELECT 1 FROM _emdash_collections WHERE slug = 'posts'")).rowCount ? true : undefined));
		await client.query("BEGIN");
		const { rows } = await client.query<{ id: string }>(
			`INSERT INTO users (id, email, name, role, email_verified) VALUES ($1, $2, $3, 30, 1)
			 ON CONFLICT (email) DO UPDATE SET role = EXCLUDED.role, name = EXCLUDED.name RETURNING id`,
			[ulid(), "engine-author@aeo.local", "AEO engine"],
		);
		await client.query("DELETE FROM _emdash_api_tokens WHERE name = $1", [AUTHOR_TOKEN_NAME]);
		const raw = `ec_pat_${randomBytes(32).toString("base64url")}`;
		await client.query(`INSERT INTO _emdash_api_tokens (id, name, token_hash, prefix, user_id, scopes) VALUES ($1, $2, $3, $4, $5, $6)`, [
			ulid(),
			AUTHOR_TOKEN_NAME,
			createHash("sha256").update(raw, "utf8").digest("base64url"),
			raw.slice(0, 11),
			rows[0]!.id,
			JSON.stringify(["content:read", "content:write", "media:read", "media:write"]),
		]);
		const setOption = (name: string, value: unknown) =>
			client.query(`INSERT INTO options (name, value) VALUES ($1, $2) ON CONFLICT (name) DO UPDATE SET value = EXCLUDED.value`, [name, JSON.stringify(value)]);
		// EmDash's sitemap prefers the stored site URL: keep it equal to EMDASH_SITE_URL.
		await setOption("site:url", `https://${site.profile.domain}`);
		await setOption("site:title", site.profile.name);
		await setOption("emdash:setup_complete", true);
		await client.query("COMMIT");
		return raw;
	} catch (err) {
		await client.query("ROLLBACK").catch(() => {});
		throw err;
	} finally {
		await client.end();
	}
}

/** One database per site, owned by its own role; no other role (and not the site's) can connect to other databases. */
async function ensureDatabase(env: Record<string, string>, e: RegistryEntry) {
	const admin = new pg.Client({ connectionString: pgUrl(env, "postgres") });
	await admin.connect();
	try {
		const role = `"${e.dbRole}"`;
		const pw = admin.escapeLiteral(e.dbPassword);
		const exists = (await admin.query("SELECT 1 FROM pg_roles WHERE rolname = $1", [e.dbRole])).rowCount;
		await admin.query(exists ? `ALTER ROLE ${role} LOGIN PASSWORD ${pw}` : `CREATE ROLE ${role} LOGIN PASSWORD ${pw}`);
		if (!(await admin.query("SELECT 1 FROM pg_database WHERE datname = $1", [e.dbName])).rowCount) {
			await admin.query(`CREATE DATABASE "${e.dbName}" OWNER ${role}`);
		}
		await admin.query(`REVOKE ALL ON DATABASE "${e.dbName}" FROM PUBLIC`);
		await admin.query(`GRANT CONNECT, TEMPORARY ON DATABASE "${e.dbName}" TO ${role}`);
		// The engine database is never reachable with a site's role.
		await admin.query(`REVOKE ALL ON DATABASE aeo FROM PUBLIC`);
	} finally {
		await admin.end();
	}
	const db = new pg.Client({ connectionString: pgUrl(env, e.dbName) });
	await db.connect();
	try {
		await db.query(`ALTER SCHEMA public OWNER TO "${e.dbRole}"`);
	} finally {
		await db.end();
	}
}

function nextPort(reg: Registry, slug: string, requested?: number): number {
	const taken = new Map(Object.entries(reg.sites).map(([s, e]) => [e.port, s]));
	if (requested !== undefined) {
		if (requested < PORTS.clientFirst || requested > PORTS.clientLast) throw new Error(`--port must be ${PORTS.clientFirst}-${PORTS.clientLast}`);
		const owner = taken.get(requested);
		if (owner && owner !== slug) throw new Error(`port ${requested} is already the stand-in for ${owner}`);
		return requested;
	}
	const existing = reg.sites[slug]?.port;
	if (existing) return existing;
	// 18310 is kept for the first demo site (BeMe, `pnpm mvp:seed-beme`); others start at 18311.
	for (let p = PORTS.clientFirst + 1; p <= PORTS.clientLast; p++) if (!taken.has(p)) return p;
	throw new Error("no free client stand-in port left");
}

async function storeProbe(baseUrl: string, token: string | null): Promise<{ status: "connected" | "unreachable"; detail: string | null }> {
	if (!token) return { status: "unreachable", detail: "no token" };
	try {
		const r = await fetch(`${baseUrl}/_emdash/api/content/posts?limit=1`, { headers: { authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(5000) });
		await r.body?.cancel();
		return r.ok ? { status: "connected", detail: null } : { status: "unreachable", detail: `HTTP ${r.status}` };
	} catch (err) {
		return { status: "unreachable", detail: (err as Error).message };
	}
}

export async function provision(ref: string, opts: { port?: number } = {}) {
	const e = await engine();
	try {
		const site = await findSite(e.db, ref);
		if (site.profile.path !== SITE_PATH) throw new Error(`site ${site.slug} uses path ${site.profile.path}; the site image serves ${SITE_PATH} only`);
		const reg = loadRegistry();
		const slug = site.slug;
		const role = `site_${slug.replace(/-/g, "_")}`;
		const entry: RegistryEntry = {
			siteId: site.id,
			domain: site.profile.domain,
			port: nextPort(reg, slug, opts.port),
			dbName: role,
			dbRole: role,
			dbPassword: reg.sites[slug]?.dbPassword ?? randomBytes(24).toString("base64url"),
		};
		reg.sites[slug] = entry;
		saveRegistry(reg);
		console.log(`[provision] ${site.profile.domain} (site ${slug}): database ${entry.dbName}, stand-in port ${entry.port}`);

		await ensureDatabase(e.env, entry);
		await render(e.db, e.env);
		compose(["up", "-d", "--wait", "--wait-timeout", "300", "engine-edge", "client-proxy", `site-${slug}`]);

		const blog = `http://${HOST}:${entry.port}${SITE_PATH}/`;
		await waitFor(`${blog} to answer 200`, async () => ((await fetch(blog).catch(() => null))?.ok ? true : undefined));
		const token = await mintAuthorToken(e.env, entry, site);
		await e.secrets.forSite(site.id).put(EMDASH_TOKEN_SECRET, token);

		const baseUrl = `http://engine-edge:8001/s/${slug}`;
		// The admin's "View on site" opens the stand-in, which plays the client's domain locally.
		const viewBaseUrl = `http://${HOST}:${entry.port}`;
		if (site.profile.store.baseUrl !== baseUrl || site.profile.store.viewBaseUrl !== viewBaseUrl) {
			await e.sites.update(site.id, { store: { kind: "emdash", baseUrl, viewBaseUrl } }, "system:provision");
		}
		await e.db.forSite(site.id).audit.write({ action: "site.store-provisioned", actor: "system:provision", subjectType: "site", subjectId: site.id, detail: { baseUrl, clientPort: entry.port } });

		const probe = await storeProbe(`http://${HOST}:${PORTS.edgeInternal}/s/${slug}`, token);
		if (probe.status !== "connected") throw new Error(`the store does not accept the new token: ${probe.detail}`);
		console.log(`[provision] ${site.profile.domain}: store connected; blog at ${blog} (stands in for https://${site.profile.domain}${SITE_PATH}/)`);
	} finally {
		await e.close();
	}
}

export async function deprovision(ref: string, opts: { purge?: boolean } = {}) {
	const e = await engine();
	try {
		const site = await findSite(e.db, ref);
		const reg = loadRegistry();
		const entry = reg.sites[site.slug];
		if (entry) compose(["rm", "-s", "-f", `site-${site.slug}`]);
		delete reg.sites[site.slug];
		saveRegistry(reg);
		await render(e.db, e.env);
		compose(["up", "-d", "--wait", "client-proxy"]);
		await e.secrets.forSite(site.id).delete(EMDASH_TOKEN_SECRET);
		if (site.profile.store.baseUrl) await e.sites.update(site.id, { store: { kind: "emdash", baseUrl: null, viewBaseUrl: null } }, "system:provision");
		const role = entry?.dbRole ?? `site_${site.slug.replace(/-/g, "_")}`;
		if (opts.purge) {
			const admin = new pg.Client({ connectionString: pgUrl(e.env, "postgres") });
			await admin.connect();
			try {
				await admin.query(`DROP DATABASE IF EXISTS "${role}" WITH (FORCE)`);
				await admin.query(`DROP ROLE IF EXISTS "${role}"`);
			} finally {
				await admin.end();
			}
		}
		await e.db.forSite(site.id).audit.write({ action: "site.store-deprovisioned", actor: "system:provision", subjectType: "site", subjectId: site.id, detail: { purged: Boolean(opts.purge) } });
		console.log(`[deprovision] ${site.profile.domain}: container and stand-in removed, token deleted${opts.purge ? ", database purged" : `; database ${role} kept (pass --purge to delete it)`}`);
	} finally {
		await e.close();
	}
}

// --- BeMe seed

/** BeMe's engine site profile, from the reader theme's profile (apps/site/profiles/beme.json, read from bemeapp.ai). */
export function bemeProfile(): SiteProfileInput {
	const beme = JSON.parse(readFileSync(path.join(REPO_DIR, "apps/site/profiles/beme.json"), "utf8"));
	const abs = (href: string) => (href.startsWith("/") ? `https://${beme.domain}${href}` : href);
	return {
		name: beme.siteName,
		domain: beme.domain,
		path: beme.path,
		framework: "vite",
		hookupLevel: "B",
		timeZone: "Asia/Hong_Kong",
		dailyCap: 3,
		monthlyBudgetUsd: 150,
		paused: true,
		allowedOutboundDomains: ["t.me", "telegram.org"],
		forbiddenClaims: ["guaranteed income", "guaranteed earnings"],
		forbiddenTopics: [],
		theme: {
			colours: { primary: beme.colors.accent, ...beme.colors },
			fonts: { heading: beme.fonts.heading, body: beme.fonts.body, headingWeight: beme.fonts.headingWeight, faces: beme.fonts.faces },
			logo: beme.logo,
			legalName: beme.legalName,
			blog: beme.blog,
			headerLinks: beme.header.map((l: { label: string; href: string }) => ({ label: l.label, url: abs(l.href) })),
			headerCta: beme.headerCta,
			footerGroups: beme.footer,
		},
		callsToAction: beme.ctas.map((c: { id: string; label: string; href: string; title?: string; text?: string }, i: number) => ({
			id: c.id,
			label: c.label,
			url: abs(c.href),
			placement: i === 0 ? "end" : "inline",
			...(c.title ? { title: c.title } : {}),
			...(c.text ? { text: c.text } : {}),
		})),
	};
}

/**
 * An admin API session for the local operator, as a person signing in would
 * get (email + current TOTP code). Codes are single-use per 30 s step, so a
 * refused code is retried once on the next step.
 */
export async function operatorSession(env = readEnv()): Promise<(path: string, init?: { method?: string; body?: unknown }) => Promise<{ status: number; body: any }>> {
	const e = await engine(env);
	let cookie = "";
	try {
		const email = (env.MVP_OPERATOR_EMAIL || "operator@kdi.local").toLowerCase();
		const auth = createAuth({ db: e.db, envelope: e.envelope, clock: systemClock });
		if (!(await e.db.operators.findByEmail(email))) throw new Error(`no operator ${email}: run pnpm mvp:up`);
		for (let attempt = 0; attempt < 2 && !cookie; attempt++) {
			if (attempt) await new Promise((r) => setTimeout(r, 31_000));
			const res = await fetch(`http://${HOST}:${PORTS.api}/api/auth/login`, {
				method: "POST",
				headers: { "content-type": "application/json" },
				body: JSON.stringify({ email, code: await auth.currentCode(email) }),
			});
			if (res.ok) cookie = res.headers.get("set-cookie")!.split(";")[0]!;
		}
	} finally {
		await e.close();
	}
	if (!cookie) throw new Error("operator login failed");
	return async (p, init = {}) => {
		const res = await fetch(`http://${HOST}:${PORTS.api}${p}`, {
			method: init.method ?? "GET",
			headers: { cookie, ...(init.body !== undefined ? { "content-type": "application/json" } : {}) },
			body: init.body === undefined ? undefined : JSON.stringify(init.body),
		});
		const text = await res.text();
		let body: unknown = text;
		try {
			body = text ? JSON.parse(text) : null;
		} catch {}
		return { status: res.status, body };
	};
}

/**
 * BeMe as an operator would set it up, through the admin API: create the site
 * (paused), give it its EmDash, connect its code checkout (LOCAL_REPO_DIR,
 * mounted read-only into the worker) and queue onboarding (crawl → code-read →
 * brand-pack, which call Claude when the worker has ANTHROPIC_API_KEY).
 * Idempotent; `--no-onboard` skips the onboarding jobs.
 */
export async function seedBeme(opts: { onboard?: boolean } = {}) {
	const env = readEnv();
	const api = await operatorSession(env);
	const profile = SiteProfileSchema.parse(bemeProfile());
	const list = await api("/api/sites");
	let site: Site | undefined = (list.body.sites as Site[]).find((s) => s.profile.domain === profile.domain);
	if (!site) {
		const created = await api("/api/sites", { method: "POST", body: { profile } });
		if (created.status !== 201) throw new Error(`creating BeMe failed: ${created.status} ${JSON.stringify(created.body)}`);
		site = created.body.site as Site;
	}
	console.log(`[seed-beme] site ${site.slug} (${site.id}), ${site.profile.paused ? "paused" : "live"}`);

	// BeMe's own public files (logo, fonts) for the stand-in, when `pnpm demo:assets` has fetched them.
	const assets = path.join(REPO_DIR, "infra/demo/.runtime/client-assets/beme");
	if (existsSync(assets)) {
		cpSync(assets, path.join(RUNTIME, "client-assets", site.slug), { recursive: true });
		console.log("[seed-beme] copied BeMe's logo and fonts into the stand-in");
	} else {
		console.log("[seed-beme] no BeMe logo/fonts locally (run `pnpm demo:assets` once); the blog falls back to the wordmark text and system fonts");
	}
	await provision(site.id, { port: PORTS.clientFirst });

	if (env.LOCAL_REPO_DIR) {
		if (site.profile.repo.provider !== "local" || !site.profile.repo.connected) {
			const r = await api(`/api/sites/${site.id}/knowledge/repo`, { method: "PUT", body: { provider: "local", path: "/repos/site" } });
			if (r.status !== 200) throw new Error(`connecting the repository failed: ${r.status} ${JSON.stringify(r.body)}`);
		}
		console.log("[seed-beme] repository: the local checkout in LOCAL_REPO_DIR (read-only at /repos/site in the worker)");
	} else {
		console.log("[seed-beme] no LOCAL_REPO_DIR in infra/mvp/.env: BeMe has no repository connected (code-read is skipped)");
	}
	if (opts.onboard !== false) {
		const r = await api(`/api/sites/${site.id}/knowledge/onboard`, { method: "POST", body: {} });
		if (r.status !== 202) throw new Error(`queueing onboarding failed: ${r.status} ${JSON.stringify(r.body)}`);
		console.log(`[seed-beme] onboarding queued: ${(r.body.queued as string[]).join(" → ")} (watch: Runs in the admin, or GET /api/sites/${site.id}/knowledge/status)`);
	}
	console.log("[seed-beme] BeMe stays paused: resume it in the admin to publish.");
}

// --- operator and status

async function operator() {
	const e = await engine();
	try {
		const email = (e.env.MVP_OPERATOR_EMAIL || "operator@kdi.local").toLowerCase();
		const auth = createAuth({ db: e.db, envelope: e.envelope, clock: systemClock });
		if (await e.db.operators.findByEmail(email)) {
			console.log(`Operator ${email} exists. Current code: pnpm mvp:code`);
		} else {
			const { otpauthUri } = await auth.createOperator(email);
			console.log(`Created operator ${email}. Add this to an authenticator app (or render it as a QR code):`);
			console.log(`  ${otpauthUri}`);
			console.log("Without an app, `pnpm mvp:code` prints the current code (local only).");
		}
		console.log(`Sign in:            http://${HOST}:${PORTS.api}/  (email ${email} + 6-digit code)`);
		console.log(`One-click dev login: pnpm mvp:admin, then http://${HOST}:${PORTS.devApi}/ (a second API on 127.0.0.1 with ADMIN_DEV_LOGIN=1)`);
	} finally {
		await e.close();
	}
}

/** Print the operator's otpauth URI again (it is a secret: local terminal only, never paste it anywhere). */
async function otpauth() {
	const e = await engine();
	try {
		const email = (e.env.MVP_OPERATOR_EMAIL || "operator@kdi.local").toLowerCase();
		console.log(await createAuth({ db: e.db, envelope: e.envelope, clock: systemClock }).otpauthUri(email));
	} finally {
		await e.close();
	}
}

async function code() {
	const e = await engine();
	try {
		const email = (e.env.MVP_OPERATOR_EMAIL || "operator@kdi.local").toLowerCase();
		console.log(await createAuth({ db: e.db, envelope: e.envelope, clock: systemClock }).currentCode(email));
	} finally {
		await e.close();
	}
}

async function status() {
	let e: Awaited<ReturnType<typeof engine>>;
	try {
		e = await engine();
		await e.db.ping();
	} catch (err) {
		console.log(`engine database not reachable (${(err as Error).message}); is the stack up? pnpm mvp:up`);
		return;
	}
	try {
		const reg = loadRegistry();
		const sites = await e.db.sites.list();
		console.log(`Admin + API:   http://${HOST}:${PORTS.api}/   (health: /api/health)`);
		console.log(`Engine edge:   public http://${HOST}:${PORTS.edgePublic}/s/{site}/blog/   internal http://${HOST}:${PORTS.edgeInternal}/s/{site}/_emdash/`);
		console.log(`Postgres:      ${HOST}:${PORTS.postgres}   Redis: ${HOST}:${PORTS.redis}`);
		if (sites.length === 0) console.log("Sites:         none yet (pnpm mvp:seed-beme, or create one in the admin and run pnpm site:provision <domain>)");
		for (const s of sites) {
			const r = reg.sites[s.slug];
			const token = await e.secrets.forSite(s.id).reveal(EMDASH_TOKEN_SECRET);
			const store = !r || !s.profile.store.baseUrl || !token ? { status: "not_provisioned", detail: null } : await storeProbe(`http://${HOST}:${PORTS.edgeInternal}/s/${s.slug}`, token);
			console.log(
				`Site ${s.profile.domain} (${s.slug}): ${s.profile.paused ? "paused" : "live"}, store ${store.status}${store.detail ? ` (${store.detail})` : ""}` +
					(r ? `\n  blog: http://${HOST}:${r.port}${s.profile.path}/  (stands in for https://${s.profile.domain}${s.profile.path}/)` : ""),
			);
		}
	} finally {
		await e.close();
	}
}

/** A second API on the host, bound to 127.0.0.1 so one-click dev login is allowed (never in production). */
function admin() {
	const env = readEnv();
	// The host API serves the built admin (apps/admin/dist); build it once if this checkout has none.
	if (!existsSync(path.join(REPO_DIR, "apps/admin/dist/index.html"))) {
		console.log("[admin] building the admin UI once (apps/admin/dist) ...");
		const built = spawnSync("pnpm", ["--filter", "admin", "build"], { cwd: REPO_DIR, stdio: "inherit" });
		if (built.status !== 0) throw new Error("building the admin UI failed");
	}
	const child = spawn("node", [path.join(REPO_DIR, "apps/engine/src/main.ts"), "api"], {
		cwd: path.join(REPO_DIR, "apps/engine"),
		stdio: "inherit",
		env: {
			...process.env,
			NODE_ENV: "development",
			DATABASE_URL: pgUrl(env),
			REDIS_URL: `redis://${HOST}:${PORTS.redis}`,
			ENGINE_MASTER_KEYS: env.ENGINE_MASTER_KEYS,
			ENGINE_INTERNAL_KEY: env.ENGINE_INTERNAL_KEY,
			API_HOST: HOST,
			API_PORT: String(PORTS.devApi),
			ADMIN_DEV_LOGIN: "1",
			MIGRATE_ON_START: "0",
		},
	});
	child.on("exit", (c) => process.exit(c ?? 0));
}

// --- main

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
	const [cmd, ...args] = process.argv.slice(2);
	const flag = (name: string) => {
		const i = args.indexOf(name);
		return i >= 0 ? (args[i + 1] ?? "") : undefined;
	};
	const positional = args.filter((a, i) => !a.startsWith("--") && !(i > 0 && args[i - 1] === "--port"));
	const need = () => {
		if (!positional[0]) throw new Error(`usage: ${cmd} <site-id|slug|domain>`);
		return positional[0];
	};
	const run = async () => {
		switch (cmd) {
			case "operator":
				return operator();
			case "code":
				return code();
			case "otpauth":
				return otpauth();
			case "admin":
				return admin();
			case "status":
				return status();
			case "provision":
				return provision(need(), { port: flag("--port") ? Number(flag("--port")) : undefined });
			case "deprovision":
				return deprovision(need(), { purge: args.includes("--purge") });
			case "seed-beme":
				return seedBeme({ onboard: !args.includes("--no-onboard") });
			case "render": {
				const e = await engine();
				try {
					return await render(e.db, e.env);
				} finally {
					await e.close();
				}
			}
			default:
				throw new Error("usage: mvp.ts operator|code|otpauth|admin|status|provision|deprovision|seed-beme|render");
		}
	};
	run().catch((err) => {
		console.error(`error: ${(err as Error).message}`);
		process.exit(1);
	});
}
