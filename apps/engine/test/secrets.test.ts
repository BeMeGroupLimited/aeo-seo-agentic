import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createSecrets } from "../src/secrets/index.ts";
import { createEnvelope, generateMasterKey, parseKeyring } from "../src/secrets/envelope.ts";
import { createTestEngine, type TestEngine } from "./harness.ts";

const k1 = generateMasterKey();
const k2 = generateMasterKey();

let t: TestEngine;
beforeAll(async () => {
	t = await createTestEngine({ keyring: parseKeyring(JSON.stringify({ 1: k1 })) });
});
afterAll(() => t.close());

describe("secrets", () => {
	it("round-trips a per-site secret without storing the plaintext", async () => {
		const site = await t.createSite();
		await t.engine.secrets.forSite(site.id).put("emdash-token", "tok-123456789");
		expect(await t.engine.secrets.forSite(site.id).reveal("emdash-token")).toBe("tok-123456789");
		const stored = await t.db.forSite(site.id).secrets.get("emdash-token");
		expect(stored!.keyVersion).toBe(1);
		expect(stored!.ciphertext).not.toContain("tok-123456789");
		expect(stored!.ciphertext).not.toContain(Buffer.from("tok-123456789").toString("base64"));
	});

	it("binds a ciphertext to its site and kind", () => {
		const env = createEnvelope(parseKeyring(JSON.stringify({ 1: k1 })));
		const { sealed } = env.seal("v", "site|a|emdash-token");
		expect(env.open(sealed, "site|a|emdash-token")).toBe("v");
		expect(() => env.open(sealed, "site|b|emdash-token")).toThrow();
		expect(() => env.open(sealed, "site|a|github")).toThrow();
	});

	it("rotates to a new master key and keeps every value readable", async () => {
		const site = await t.createSite();
		await t.engine.secrets.forSite(site.id).put("gsc", "gsc-secret");
		await t.engine.secrets.forSite(site.id).put("ga4", "ga4-secret");

		const both = createSecrets({ db: t.db, envelope: createEnvelope(parseKeyring(JSON.stringify({ 1: k1, 2: k2 }))) });
		expect(await both.forSite(site.id).rotate()).toBe(2);
		expect((await t.db.forSite(site.id).secrets.list()).map((s) => s.keyVersion)).toEqual([2, 2]);
		expect(await both.forSite(site.id).rotate()).toBe(0);

		const onlyNew = createSecrets({ db: t.db, envelope: createEnvelope(parseKeyring(JSON.stringify({ 2: k2 }))) });
		expect(await onlyNew.forSite(site.id).reveal("gsc")).toBe("gsc-secret");
		expect(await onlyNew.forSite(site.id).reveal("ga4")).toBe("ga4-secret");
	});

	it("rejects malformed master keys", () => {
		expect(() => parseKeyring("{}")).toThrow(/no keys/);
		expect(() => parseKeyring(JSON.stringify({ 1: "short" }))).toThrow(/32 bytes/);
		expect(() => parseKeyring(JSON.stringify({ 1: k1 }), 2)).toThrow(/not in/);
	});

	it("accepts secrets over HTTP but never returns their values", async () => {
		const site = await t.createSite();
		const { cookie } = await t.login();
		expect((await t.request(`/api/sites/${site.id}/secrets/emdash-token`, { method: "PUT", cookie, body: { value: "s3cret-value" } })).status).toBe(200);
		const list = await t.request(`/api/sites/${site.id}/secrets`, { cookie });
		const text = await list.text();
		expect(text).toContain("emdash-token");
		expect(text).not.toContain("s3cret-value");
		expect((await t.db.forSite(site.id).audit.list()).some((e) => e.action === "secret.set" && e.subjectId === "emdash-token")).toBe(true);
	});
});
