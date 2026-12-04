import { describe, expect, it } from "vitest";
import { signHmac, verifyHmacSignature } from "../src/http/hmac.ts";

describe("webhook HMAC", () => {
	const secret = "webhook-secret";
	const payload = JSON.stringify({ ref: "refs/heads/main" });

	it("accepts a correct GitHub-style signature", () => {
		expect(verifyHmacSignature({ secret, payload, signature: signHmac(secret, payload) })).toBe(true);
		expect(verifyHmacSignature({ secret, payload: Buffer.from(payload), signature: signHmac(secret, payload) })).toBe(true);
	});

	it("rejects bad, missing, malformed and tampered signatures", () => {
		const good = signHmac(secret, payload);
		expect(verifyHmacSignature({ secret: "other", payload, signature: good })).toBe(false);
		expect(verifyHmacSignature({ secret, payload: payload + " ", signature: good })).toBe(false);
		expect(verifyHmacSignature({ secret, payload, signature: undefined })).toBe(false);
		expect(verifyHmacSignature({ secret, payload, signature: good.replace("sha256=", "sha1=") })).toBe(false);
		expect(verifyHmacSignature({ secret, payload, signature: "sha256=zz" })).toBe(false);
		expect(verifyHmacSignature({ secret, payload, signature: good.slice(0, -2) + (good.endsWith("00") ? "11" : "00") })).toBe(false);
	});
});
