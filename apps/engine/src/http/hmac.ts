import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Verify a webhook HMAC-SHA256 signature (GitHub style: `X-Hub-Signature-256:
 * sha256=<hex>`). Compare against the raw request body bytes, never a
 * re-serialised JSON. Constant-time.
 */
export function verifyHmacSignature(opts: { secret: string; payload: string | Uint8Array; signature: string | null | undefined; prefix?: string }): boolean {
	const prefix = opts.prefix ?? "sha256=";
	if (!opts.signature || !opts.signature.startsWith(prefix)) return false;
	const given = opts.signature.slice(prefix.length);
	if (!/^[0-9a-f]{64}$/i.test(given)) return false;
	const expected = createHmac("sha256", opts.secret).update(opts.payload).digest();
	return timingSafeEqual(expected, Buffer.from(given, "hex"));
}

export function signHmac(secret: string, payload: string | Uint8Array, prefix = "sha256="): string {
	return prefix + createHmac("sha256", secret).update(payload).digest("hex");
}
