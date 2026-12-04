import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestEngine, type TestEngine } from "./harness.ts";

// A stand-in admin build: index.html plus one hashed asset.
const dir = mkdtempSync(join(process.env.TMPDIR ?? tmpdir(), "admin-dist-"));
mkdirSync(join(dir, "assets"));
writeFileSync(join(dir, "index.html"), "<!doctype html><title>KDI</title><div id=root></div>");
writeFileSync(join(dir, "assets", "app-abc123.js"), "console.log('admin')");

let t: TestEngine;
const before = process.env.ADMIN_DIST_DIR;
beforeAll(async () => {
	process.env.ADMIN_DIST_DIR = dir;
	t = await createTestEngine();
});
afterAll(async () => {
	if (before === undefined) delete process.env.ADMIN_DIST_DIR;
	else process.env.ADMIN_DIST_DIR = before;
	await t.close();
	rmSync(dir, { recursive: true, force: true });
});

describe("admin UI static mount", () => {
	it("serves the app at / and falls back to index.html for client routes", async () => {
		for (const path of ["/", "/sign-in", "/sites/bemeapp-ai/keywords?tab=backlog"]) {
			const res = await t.request(path);
			expect(res.status).toBe(200);
			expect(res.headers.get("content-type")).toContain("text/html");
			expect(res.headers.get("cache-control")).toBe("no-cache");
			expect(await res.text()).toContain("<title>KDI</title>");
		}
	});

	it("serves hashed assets with a long cache, and 404s for missing files", async () => {
		const asset = await t.request("/assets/app-abc123.js");
		expect(asset.status).toBe(200);
		expect(asset.headers.get("content-type")).toContain("text/javascript");
		expect(asset.headers.get("cache-control")).toContain("immutable");
		expect((await t.request("/assets/missing-123.js")).status).toBe(404);
	});

	it("never shadows /api or /internal: unknown API paths stay JSON 404 and auth still applies", async () => {
		const unknown = await t.request("/api/nope");
		expect(unknown.status).toBe(401); // the session check runs before routing
		const { cookie } = await t.login();
		const missing = await t.request("/api/nope", { cookie });
		expect(missing.status).toBe(404);
		expect(await missing.json()).toMatchObject({ error: { code: "not_found" } });
		const internal = await t.request("/internal/anything");
		expect(internal.headers.get("content-type") ?? "").not.toContain("text/html");
		const health = await t.request("/api/health");
		expect(health.headers.get("content-type")).toContain("application/json");
	});

	it("does not serve files outside the build directory", async () => {
		for (const path of ["/..%2f..%2fpackage.json", "/%2e%2e/%2e%2e/etc/passwd", "/assets/..%2f..%2findex.html.bak"]) {
			const res = await t.request(path);
			const body = await res.text();
			expect(body).not.toContain('"name"');
			expect(body).not.toContain("root:");
		}
	});
});
