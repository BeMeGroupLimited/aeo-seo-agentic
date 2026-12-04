import type { KnowledgeStatusResponse, Site } from "@aeo/contracts";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { signHmac } from "../src/http/hmac.ts";
import { configureKnowledge, resetKnowledgePorts } from "../src/knowledge/index.ts";
import type { ModelRequest } from "../src/model/port.ts";
import { createTestEngine, type TestEngine } from "./harness.ts";

// Planted secrets are assembled at run time so no credential-shaped literal sits in the repo.
const join = (...p: string[]) => p.join("");
const PLANTED = {
	stripe: join("sk_", "live_", "51HqLyjWDarjtT1zdp7dcXyZ", "a1b2c3d4"),
	github: join("gh", "p_", "R4nd0mT0k3nV4lu3F0rT3st1ngOnly0123"),
	dbPassword: join("hunter2", "-db-", "Pa55"),
	envValue: join("planted", "-env-", "value-7731"),
	privateKeyBody: join("MIIEowIBAAKCAQEA", "plantedPrivateKeyMaterial0123456789"),
	pemFile: join("pem", "-file-", "content-9921"),
	salt: join("Zx9Qw8Er7Ty6Ui5Op4As3D", "f2Gh1Jk0L"),
	jwt: join("eyJhbGciOiJIUzI1NiJ9", ".", "eyJyb2xlIjoic2VydmljZV9yb2xlIn0", ".", "c2lnbmF0dXJlLXBsYW50ZWQtZm9yLXRlc3Q"),
};

async function makeFixtureRepo(): Promise<string> {
	const root = await mkdtemp(path.join(os.tmpdir(), "aeo-knowledge-repo-"));
	const files: Record<string, string> = {
		"README.md": "# Acme\nAcme lets creators sell memberships to fans. Plans: Free and Pro.\n",
		"package.json": JSON.stringify({ name: "acme", description: "Creator memberships", dependencies: { stripe: "1.0.0", "@supabase/supabase-js": "2.0.0" } }),
		"src/pages/Pricing.tsx": [
			"export const PRO_PRICE_USD = 9;",
			`const STRIPE_KEY = "${PLANTED.stripe}";`,
			`const GH = '${PLANTED.github}';`,
			`const DATABASE_URL = "postgres://admin:${PLANTED.dbPassword}@db.internal:5432/acme";`,
			`const signingSalt = "${PLANTED.salt}";`,
			`const SERVICE_ROLE = "${PLANTED.jwt}";`,
			"export function Pricing() { return <h1>Pro is $9 a month</h1>; }",
		].join("\n"),
		"docs/setup.md": ["# Setup", "Use this key in staging:", "-----BEGIN RSA PRIVATE KEY-----", PLANTED.privateKeyBody, "-----END RSA PRIVATE KEY-----", "Payouts are weekly."].join("\n"),
		".env": `STRIPE_SECRET_KEY=${PLANTED.envValue}\n`,
		"certs/server.pem": PLANTED.pemFile,
		"node_modules/leftpad/README.md": "# leftpad dependency readme",
		"src/pages/Pricing.test.tsx": `test("x", () => "${PLANTED.envValue}")`,
		"pnpm-lock.yaml": "lockfileVersion: 9",
	};
	for (const [rel, content] of Object.entries(files)) {
		await mkdir(path.dirname(path.join(root, rel)), { recursive: true });
		await writeFile(path.join(root, rel), content);
	}
	return root;
}

let t: TestEngine;
let cookie: string;
let repoDir: string;
beforeAll(async () => {
	t = await createTestEngine();
	({ cookie } = await t.login());
	repoDir = await makeFixtureRepo();
});
afterAll(async () => {
	resetKnowledgePorts();
	await rm(repoDir, { recursive: true, force: true });
	await t.close();
});
afterEach(() => resetKnowledgePorts());

const json = async <T>(res: Response) => (await res.json()) as T;
const allModelInput = () => JSON.stringify(t.model.calls.map((c: ModelRequest) => ({ system: c.system, messages: c.messages })));

/** A scripted code reader that cites files it was shown, plus one it was not. */
function scriptCodeReader() {
	t.model.script("code-reader", {
		facts: [
			{ kind: "pricing", fact: "The Pro plan costs 9 US dollars per month.", files: ["src/pages/Pricing.tsx"] },
			{ kind: "feature", fact: "Creators sell memberships to their fans.", files: ["README.md", "package.json"] },
			{ kind: "integration", fact: "Payments run on Stripe.", files: ["package.json"] },
			{ kind: "other", fact: "A fact pointing at a file that was never shown.", files: ["src/secret-plans.ts"] },
		],
	});
}

async function connectLocal(site: Site) {
	const res = await t.request(`/api/sites/${site.id}/knowledge/repo`, { method: "PUT", cookie, body: { provider: "local", path: repoDir } });
	expect(res.status).toBe(200);
	return (await json<{ site: Site }>(res)).site;
}

describe("code-read job", () => {
	it("never sends planted secrets, .env files or keys to the model (secret scrub)", async () => {
		const site = await connectLocal(await t.createSite());
		scriptCodeReader();
		const before = t.model.calls.length;
		const { run } = await t.runJob({ name: "code-read", siteId: site.id, idempotencyKey: "scrub" });
		expect(run.status).toBe("succeeded");
		expect(t.model.calls.length).toBeGreaterThan(before);

		// The one place a test reads model input: proving the security control.
		const sent = allModelInput();
		for (const [name, value] of Object.entries(PLANTED)) expect(sent, `planted ${name} reached the model`).not.toContain(value);
		expect(sent).not.toContain("BEGIN RSA PRIVATE KEY");
		expect(sent).not.toContain("leftpad dependency readme");
		expect(sent).toContain("PRO_PRICE_USD"); // the product code itself was read
	});

	it("stores product facts as code chunks with file references, replacing the previous read", async () => {
		const site = await connectLocal(await t.createSite());
		scriptCodeReader();
		const first = await t.runJob({ name: "code-read", siteId: site.id, idempotencyKey: "read-1" });
		expect(first.run.status).toBe("succeeded");
		const chunks = await t.db.forSite(site.id).kbChunks.list({ source: "code" });
		expect(chunks.map((c) => c.text).sort()).toEqual(["Creators sell memberships to their fans.", "Payments run on Stripe.", "The Pro plan costs 9 US dollars per month."]);
		expect(chunks.find((c) => c.text.startsWith("The Pro plan"))).toMatchObject({ sourceRef: "src/pages/Pricing.tsx", evidential: true, meta: { kind: "pricing", files: ["src/pages/Pricing.tsx"] } });

		t.model.script("code-reader", { facts: [{ kind: "pricing", fact: "The Pro plan costs 12 US dollars per month.", files: ["src/pages/Pricing.tsx"] }] });
		const second = await t.runJob({ name: "code-read", siteId: site.id, idempotencyKey: "read-2" });
		expect(second.run.status).toBe("succeeded");
		const after = await t.db.forSite(site.id).kbChunks.list({ source: "code" });
		expect(after.map((c) => c.text)).toEqual(["The Pro plan costs 12 US dollars per month."]);
	});

	it("blocks resume until the repository is connected and read once", async () => {
		const site = await t.createSite({ repo: { provider: "github", url: "https://github.com/acme/app" } });
		const blocked = await t.request(`/api/sites/${site.id}/resume`, { method: "POST", cookie, body: {} });
		expect(blocked.status).toBe(409);
		expect(await json(blocked)).toMatchObject({ error: { code: "setup_incomplete", details: { blockers: ["repo_not_connected", "code_read_pending"] } } });

		await connectLocal(site);
		const status = await json<KnowledgeStatusResponse>(await t.request(`/api/sites/${site.id}/knowledge/status`, { cookie }));
		expect(status.setupBlockers).toEqual(["code_read_pending"]);
		expect((await t.request(`/api/sites/${site.id}/resume`, { method: "POST", cookie, body: {} })).status).toBe(409);

		scriptCodeReader();
		await t.runJob({ name: "code-read", siteId: site.id, idempotencyKey: "setup" });
		const ok = await t.request(`/api/sites/${site.id}/resume`, { method: "POST", cookie, body: {} });
		expect(ok.status).toBe(200);
		expect((await json<{ site: Site }>(ok)).site.profile.paused).toBe(false);
	});

	it("lets a site without a repository resume (crawl-only onboarding)", async () => {
		const site = await t.createSite();
		const res = await t.request(`/api/sites/${site.id}/resume`, { method: "POST", cookie, body: {} });
		expect(res.status).toBe(200);
	});

	it("refuses a local repository in production", async () => {
		const site = await connectLocal(await t.createSite());
		configureKnowledge({ env: { NODE_ENV: "production" } });
		const { run } = await t.runJob({ name: "code-read", siteId: site.id, idempotencyKey: "prod" });
		expect(run).toMatchObject({ status: "failed", errorCode: "local_repo_refused" });
		const res = await t.request(`/api/sites/${site.id}/knowledge/repo`, { method: "PUT", cookie, body: { provider: "local", path: repoDir } });
		expect(res.status).toBe(400);
	});

	it("re-reads code on a signed push to the main branch and rejects bad signatures", async () => {
		const site = await connectLocal(await t.createSite());
		await t.request(`/api/sites/${site.id}/secrets/github-webhook`, { method: "PUT", cookie, body: { value: "webhook-shared-secret" } });
		scriptCodeReader();
		const sha = "a".repeat(40);
		const payload = JSON.stringify({ ref: "refs/heads/main", after: sha, repository: { default_branch: "main" } });
		const send = (body: string, signature: string) =>
			t.request(`/api/webhooks/github/${site.id}`, { method: "POST", body, headers: { "content-type": "application/json", "x-github-event": "push", "x-hub-signature-256": signature } });

		const forged = await send(payload, signHmac("wrong-secret", payload));
		expect(forged.status).toBe(401);
		expect(await t.db.forSite(site.id).runs.list({ job: "code-read" })).toHaveLength(0);

		const other = JSON.stringify({ ref: "refs/heads/feature-x", after: "b".repeat(40), repository: { default_branch: "main" } });
		expect((await send(other, signHmac("webhook-shared-secret", other))).status).toBe(200);
		expect(await t.db.forSite(site.id).runs.list({ job: "code-read" })).toHaveLength(0);

		const ok = await send(payload, signHmac("webhook-shared-secret", payload));
		expect(ok.status).toBe(202);
		const runs = await t.db.forSite(site.id).runs.list({ job: "code-read" });
		expect(runs).toHaveLength(1);
		expect(runs[0]).toMatchObject({ status: "succeeded", trigger: "event", idempotencyKey: `push-${sha}` });

		// GitHub redelivers: the same commit does not read twice.
		await send(payload, signHmac("webhook-shared-secret", payload));
		expect(await t.db.forSite(site.id).runs.list({ job: "code-read" })).toHaveLength(1);
	});

	it("reads a GitHub repository through the API with the site's read-only token", async () => {
		const sha = "c".repeat(40);
		const blobs: Record<string, string> = {
			"README.md": "# Acme\nAcme lets creators sell memberships.",
			"src/pages/Pricing.tsx": `export const PRO = 9; const KEY = "${PLANTED.stripe}";`,
			".env": `SECRET=${PLANTED.envValue}`,
		};
		const seenAuth: (string | null)[] = [];
		configureKnowledge({
			githubApi: "https://github-api.test",
			fetch: (async (input: string | URL | Request, init?: RequestInit) => {
				const url = new URL(String(input));
				seenAuth.push(new Headers(init?.headers).get("authorization"));
				const reply = (body: unknown) => new Response(JSON.stringify(body), { headers: { "content-type": "application/json" } });
				if (url.pathname === "/repos/acme/app") return reply({ default_branch: "main" });
				if (url.pathname === "/repos/acme/app/branches/main") return reply({ commit: { sha } });
				if (url.pathname === `/repos/acme/app/git/trees/${sha}`)
					return reply({ tree: Object.entries(blobs).map(([path, c], i) => ({ path, type: "blob", size: c.length, sha: `blob${i}` })) });
				const blob = /^\/repos\/acme\/app\/git\/blobs\/blob(\d+)$/.exec(url.pathname);
				if (blob) return reply({ encoding: "base64", content: Buffer.from(Object.values(blobs)[Number(blob[1])]!).toString("base64") });
				return new Response("{}", { status: 404 });
			}) as typeof fetch,
		});
		const site = await t.createSite();
		const base = `/api/sites/${site.id}/knowledge/repo`;
		const noToken = await t.request(base, { method: "PUT", cookie, body: { provider: "github", url: "https://github.com/acme/app" } });
		expect(noToken.status).toBe(400);
		await t.request(`/api/sites/${site.id}/secrets/github-token`, { method: "PUT", cookie, body: { value: "read-only-token-for-tests" } });
		expect((await t.request(base, { method: "PUT", cookie, body: { provider: "github", url: "https://github.com/acme/app.git" } })).status).toBe(200);

		const before = t.model.calls.length;
		t.model.script("code-reader", { facts: [{ kind: "pricing", fact: "Pro costs 9 dollars.", files: ["src/pages/Pricing.tsx"] }] });
		const { run } = await t.runJob({ name: "code-read", siteId: site.id, idempotencyKey: "gh" });
		expect(run.status).toBe("succeeded");
		expect(run.output).toMatchObject({ commit: sha, repo: "github:acme/app@main", facts: 1 });
		const chunks = await t.db.forSite(site.id).kbChunks.list({ source: "code" });
		expect(chunks[0]).toMatchObject({ text: "Pro costs 9 dollars.", meta: { commit: sha } });
		expect(seenAuth.every((a) => a === "Bearer read-only-token-for-tests")).toBe(true);
		const sent = JSON.stringify(t.model.calls.slice(before));
		expect(sent).not.toContain(PLANTED.stripe);
		expect(sent).not.toContain(PLANTED.envValue);
		expect(sent).not.toContain("read-only-token-for-tests");
	});
});
