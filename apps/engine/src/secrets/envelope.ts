import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

/**
 * AES-256-GCM envelope encryption with key versioning. Each value gets its own
 * data key (DEK); the DEK is wrapped with a versioned master key. Rotation
 * re-wraps DEKs only. The AAD binds a ciphertext to its owner (site and kind),
 * so a row copied to another site does not decrypt.
 */
export interface Keyring {
	current: number;
	keys: ReadonlyMap<number, Buffer>;
}

/** Parse `{"1":"<base64 32 bytes>", "2": "..."}`; the current key is the highest version unless given. */
export function parseKeyring(json: string, current?: number): Keyring {
	let raw: unknown;
	try {
		raw = JSON.parse(json);
	} catch {
		throw new Error("ENGINE_MASTER_KEYS must be JSON like {\"1\":\"<base64 32 bytes>\"}");
	}
	if (!raw || typeof raw !== "object") throw new Error("ENGINE_MASTER_KEYS must be a JSON object");
	const keys = new Map<number, Buffer>();
	for (const [version, b64] of Object.entries(raw as Record<string, unknown>)) {
		const v = Number(version);
		if (!Number.isInteger(v) || v < 1) throw new Error(`master key version "${version}" must be a positive integer`);
		if (typeof b64 !== "string") throw new Error(`master key ${v} must be a base64 string`);
		const key = Buffer.from(b64, "base64");
		if (key.length !== 32) throw new Error(`master key ${v} must decode to 32 bytes`);
		keys.set(v, key);
	}
	if (keys.size === 0) throw new Error("ENGINE_MASTER_KEYS has no keys");
	const cur = current ?? Math.max(...keys.keys());
	if (!keys.has(cur)) throw new Error(`current master key version ${cur} is not in ENGINE_MASTER_KEYS`);
	return { current: cur, keys };
}

export function generateMasterKey(): string {
	return randomBytes(32).toString("base64");
}

interface Sealed {
	f: 1;
	k: number;
	iv: string;
	ct: string;
	tag: string;
	wiv: string;
	wdek: string;
	wtag: string;
}

function gcmEncrypt(key: Buffer, plaintext: Buffer, aad: string) {
	const iv = randomBytes(12);
	const cipher = createCipheriv("aes-256-gcm", key, iv);
	cipher.setAAD(Buffer.from(aad, "utf8"));
	const ct = Buffer.concat([cipher.update(plaintext), cipher.final()]);
	return { iv, ct, tag: cipher.getAuthTag() };
}

function gcmDecrypt(key: Buffer, iv: Buffer, ct: Buffer, tag: Buffer, aad: string): Buffer {
	const decipher = createDecipheriv("aes-256-gcm", key, iv);
	decipher.setAAD(Buffer.from(aad, "utf8"));
	decipher.setAuthTag(tag);
	return Buffer.concat([decipher.update(ct), decipher.final()]);
}

const b64 = (b: Buffer) => b.toString("base64");
const unb64 = (s: string) => Buffer.from(s, "base64");

export function createEnvelope(keyring: Keyring) {
	function masterKey(version: number): Buffer {
		const key = keyring.keys.get(version);
		if (!key) throw new Error(`master key version ${version} is not configured`);
		return key;
	}
	function wrap(dek: Buffer, aad: string) {
		const w = gcmEncrypt(masterKey(keyring.current), dek, `${aad}|dek`);
		return { k: keyring.current, wiv: b64(w.iv), wdek: b64(w.ct), wtag: b64(w.tag) };
	}
	function unwrap(s: Sealed, aad: string): Buffer {
		return gcmDecrypt(masterKey(s.k), unb64(s.wiv), unb64(s.wdek), unb64(s.wtag), `${aad}|dek`);
	}
	function parse(sealed: string): Sealed {
		const s = JSON.parse(sealed) as Sealed;
		if (s.f !== 1) throw new Error("unknown secret envelope format");
		return s;
	}
	return {
		get currentVersion() {
			return keyring.current;
		},
		seal(plaintext: string, aad: string): { sealed: string; keyVersion: number } {
			const dek = randomBytes(32);
			const body = gcmEncrypt(dek, Buffer.from(plaintext, "utf8"), aad);
			const s: Sealed = { f: 1, iv: b64(body.iv), ct: b64(body.ct), tag: b64(body.tag), ...wrap(dek, aad) };
			dek.fill(0);
			return { sealed: JSON.stringify(s), keyVersion: s.k };
		},
		open(sealed: string, aad: string): string {
			const s = parse(sealed);
			const dek = unwrap(s, aad);
			try {
				return gcmDecrypt(dek, unb64(s.iv), unb64(s.ct), unb64(s.tag), aad).toString("utf8");
			} finally {
				dek.fill(0);
			}
		},
		/** Re-wrap the data key with the current master key; the value itself is not re-encrypted. */
		rewrap(sealed: string, aad: string): { sealed: string; keyVersion: number } {
			const s = parse(sealed);
			const dek = unwrap(s, aad);
			const next: Sealed = { ...s, ...wrap(dek, aad) };
			dek.fill(0);
			return { sealed: JSON.stringify(next), keyVersion: next.k };
		},
	};
}
export type Envelope = ReturnType<typeof createEnvelope>;
