import { generate } from "otplib";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { devLoginAllowed } from "../src/auth/index.ts";
import { createTestEngine, type TestEngine } from "./harness.ts";

let t: TestEngine;
beforeAll(async () => {
	t = await createTestEngine();
});
afterAll(() => t.close());

const codeFor = (secret: string) => generate({ secret, epoch: Math.floor(t.clock.now().getTime() / 1000) });

describe("operator login (email + TOTP)", () => {
	it("needs a session for the API and sets a hardened session cookie", async () => {
		expect((await t.request("/api/sites")).status).toBe(401);
		expect((await t.request("/api/health")).status).toBe(200);

		const email = "ana@kdi.test";
		const { secret, otpauthUri } = await t.engine.auth.createOperator(email);
		expect(otpauthUri).toMatch(/^otpauth:\/\/totp\//);
		t.clock.advance(30_000);
		const res = await t.request("/api/auth/login", { method: "POST", body: { email, code: await codeFor(secret) }, https: true });
		expect(res.status).toBe(200);
		expect(await res.json()).toMatchObject({ operator: { email } });
		const setCookie = res.headers.get("set-cookie")!;
		expect(setCookie).toMatch(/^aeo_session=/);
		expect(setCookie).toMatch(/HttpOnly/i);
		expect(setCookie).toMatch(/SameSite=Lax/i);
		expect(setCookie).toMatch(/Secure/i);
		const cookie = setCookie.split(";")[0]!;

		expect((await t.request("/api/auth/me", { cookie })).status).toBe(200);
		expect((await t.request("/api/sites", { cookie })).status).toBe(200);

		await t.request("/api/auth/logout", { method: "POST", body: {}, cookie });
		expect((await t.request("/api/sites", { cookie })).status).toBe(401);
	});

	it("omits Secure on plain http for local use", async () => {
		const { secret } = await t.engine.auth.createOperator("local@kdi.test");
		t.clock.advance(30_000);
		const res = await t.request("/api/auth/login", { method: "POST", body: { email: "local@kdi.test", code: await codeFor(secret) } });
		expect(res.headers.get("set-cookie")).not.toMatch(/Secure/i);
	});

	it("rejects a wrong code and a replayed code", async () => {
		const email = "ben@kdi.test";
		const { secret } = await t.engine.auth.createOperator(email);
		t.clock.advance(30_000);
		const code = await codeFor(secret);
		const wrong = String((Number(code) + 1) % 1_000_000).padStart(6, "0");
		expect((await t.request("/api/auth/login", { method: "POST", body: { email, code: wrong } })).status).toBe(401);
		expect((await t.request("/api/auth/login", { method: "POST", body: { email, code } })).status).toBe(200);
		expect((await t.request("/api/auth/login", { method: "POST", body: { email, code } })).status).toBe(401);
		expect((await t.request("/api/auth/login", { method: "POST", body: { email: "nobody@kdi.test", code } })).status).toBe(401);
	});

	it("rate-limits repeated login attempts", async () => {
		const email = "cat@kdi.test";
		await t.engine.auth.createOperator(email);
		const statuses = [];
		for (let i = 0; i < 7; i++) {
			statuses.push((await t.request("/api/auth/login", { method: "POST", body: { email, code: "000000" } })).status);
		}
		expect(statuses.slice(0, 5).every((s) => s === 401)).toBe(true);
		expect(statuses.slice(5)).toEqual([429, 429]);
	});

	it("expires sessions", async () => {
		const { cookie } = await t.login();
		t.clock.advance(13 * 3600_000);
		expect((await t.request("/api/sites", { cookie })).status).toBe(401);
	});

	it("refuses mutating requests that are not JSON", async () => {
		const { cookie } = await t.login();
		const res = await t.request("/api/sites", { method: "POST", cookie, body: "name=x", headers: { "content-type": "application/x-www-form-urlencoded" } });
		expect(res.status).toBe(415);
	});
});

describe("dev login", () => {
	it("is allowed only with ADMIN_DEV_LOGIN=1, outside production, bound to 127.0.0.1", () => {
		expect(devLoginAllowed({ ADMIN_DEV_LOGIN: "1", NODE_ENV: "development" }, "127.0.0.1")).toBe(true);
		expect(devLoginAllowed({ ADMIN_DEV_LOGIN: "1", NODE_ENV: "production" }, "127.0.0.1")).toBe(false);
		expect(devLoginAllowed({ ADMIN_DEV_LOGIN: "1", NODE_ENV: "development" }, "0.0.0.0")).toBe(false);
		expect(devLoginAllowed({ ADMIN_DEV_LOGIN: "1", NODE_ENV: "development" }, "::")).toBe(false);
		expect(devLoginAllowed({ NODE_ENV: "development" }, "127.0.0.1")).toBe(false);
		expect(devLoginAllowed({ ADMIN_DEV_LOGIN: "true", NODE_ENV: "development" }, "127.0.0.1")).toBe(false);
	});

	it("does not exist when disabled", async () => {
		expect((await t.request("/api/auth/dev-login", { method: "POST", body: {} })).status).toBe(404);
		expect(await (await t.request("/api/auth/config")).json()).toEqual({ devLogin: false });
	});

	it("logs in with one click when enabled", async () => {
		const dev = await createTestEngine({ devLogin: true });
		try {
			expect(await (await dev.request("/api/auth/config")).json()).toEqual({ devLogin: true });
			const res = await dev.request("/api/auth/dev-login", { method: "POST", body: {} });
			expect(res.status).toBe(200);
			const cookie = res.headers.get("set-cookie")!.split(";")[0]!;
			expect((await dev.request("/api/sites", { cookie })).status).toBe(200);
		} finally {
			await dev.close();
		}
	});
});
