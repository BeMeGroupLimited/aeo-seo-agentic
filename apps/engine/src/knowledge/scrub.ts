import { findSecret } from "../model/untrusted.ts";

/**
 * Secret scrub for code before it reaches a model (spec security table:
 * "secret scrub before prompts"). Redacts known token formats, private key
 * blocks, credentials in connection strings, values assigned to secret-like
 * names, and high-entropy strings. The model router's own credential check
 * runs after this as a second line.
 */
export const REDACTED = "[REDACTED]";

const TOKEN_PATTERNS: readonly RegExp[] = [
	/sk-ant-[A-Za-z0-9_-]{10,}/g, // Anthropic
	/\bsk-(?:proj-|svcacct-)?[A-Za-z0-9_-]{20,}/g, // OpenAI
	/\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}|\bgithub_pat_[A-Za-z0-9_]{20,}/g, // GitHub
	/\bglpat-[A-Za-z0-9_-]{20,}/g, // GitLab
	/\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g, // AWS access key id
	/\bxox[abprs]-[A-Za-z0-9-]{10,}/g, // Slack
	/\bAIza[0-9A-Za-z_-]{30,}/g, // Google API key
	/\b(?:sk|rk|pk)_(?:live|test)_[A-Za-z0-9]{10,}/g, // Stripe
	/\bwhsec_[A-Za-z0-9]{20,}/g, // Stripe webhook secret
	/\bSG\.[A-Za-z0-9_-]{16,}\.[A-Za-z0-9_-]{16,}/g, // SendGrid
	/\bnpm_[A-Za-z0-9]{30,}/g, // npm
	/\bAC[0-9a-f]{32}\b|\bSK[0-9a-f]{32}\b/g, // Twilio
	/\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g, // JWT (e.g. Supabase service keys)
	/\b(?:sbp|sb_secret|sb_publishable)_[A-Za-z0-9_-]{20,}/g, // Supabase
	/\bhf_[A-Za-z0-9]{30,}/g, // Hugging Face
	/\b(?:pat|key)[A-Za-z0-9]{14}\.[a-f0-9]{64}\b/g, // Airtable
];

const PRIVATE_KEY_BLOCK = /-----BEGIN [A-Z0-9 ]*PRIVATE KEY(?: BLOCK)?-----[\s\S]*?(?:-----END [A-Z0-9 ]*PRIVATE KEY(?: BLOCK)?-----|$)/g;
/** scheme://user:password@host → keep scheme and host, drop the credentials. */
const URL_CREDENTIALS = /\b([a-z][a-z0-9+.-]{1,20}:\/\/)([^\s:/@'"`]+):([^\s@'"`]+)@/gi;
const SECRET_NAME = String.raw`(?:secret|token|passw(?:or)?d|pwd|api[_-]?key|apikey|access[_-]?key|private[_-]?key|client[_-]?secret|auth[_-]?key|credentials?|signing[_-]?key|encryption[_-]?key|session[_-]?key|dsn)`;
/** name = "value" / name: 'value' where the name says secret and the value is one quoted word. */
const SECRET_ASSIGNMENT = new RegExp(String.raw`(\w*${SECRET_NAME}\w*["']?\s*(?:=|:|=>)\s*)(["'\x60])([^\s"'\x60]{6,})\2`, "gi");
/** NAME=value lines (.env style) where the name says secret. */
const SECRET_ENV_LINE = new RegExp(String.raw`^(\s*(?:export\s+)?\w*${SECRET_NAME}\w*\s*=\s*)(\S{6,})\s*$`, "gim");
const CANDIDATE = /[A-Za-z0-9+/_=.-]{20,}/g;

/** Shannon entropy in bits per character. */
export function entropy(s: string): number {
	const freq = new Map<string, number>();
	for (const ch of s) freq.set(ch, (freq.get(ch) ?? 0) + 1);
	let h = 0;
	for (const n of freq.values()) {
		const p = n / s.length;
		h -= p * Math.log2(p);
	}
	return h;
}

function looksRandom(token: string): boolean {
	if (token.length < 20) return false;
	// Paths, dotted names and URLs are not secrets.
	if (/^[./]|\/\w+\/|\.(?:ts|tsx|js|jsx|json|md|css|html|svg|png|com|io|ai|org|net)$/i.test(token)) return false;
	const hasDigit = /\d/.test(token);
	const hasLetter = /[A-Za-z]/.test(token);
	if (!hasDigit || !hasLetter) return false;
	// Long hex strings (keys, hashes) carry at most 4 bits/char.
	if (/^[0-9a-f]{32,}$/i.test(token)) return true;
	const mixedCase = /[a-z]/.test(token) && /[A-Z]/.test(token);
	const threshold = token.length >= 32 ? 4.0 : 4.3;
	return mixedCase && entropy(token) >= threshold;
}

export interface ScrubResult {
	text: string;
	redactions: number;
}

export function scrubSecrets(input: string): ScrubResult {
	let n = 0;
	const count = (replacement: string) => () => {
		n++;
		return replacement;
	};
	let text = input.replace(PRIVATE_KEY_BLOCK, count(`${REDACTED} private key`));
	for (const re of TOKEN_PATTERNS) text = text.replace(re, count(REDACTED));
	text = text.replace(URL_CREDENTIALS, (_m, scheme: string) => {
		n++;
		return `${scheme}${REDACTED}@`;
	});
	text = text.replace(SECRET_ASSIGNMENT, (m, lhs: string, quote: string, value: string) => {
		if (value === REDACTED || /^\$\{?\w+\}?$/.test(value)) return m;
		n++;
		return `${lhs}${quote}${REDACTED}${quote}`;
	});
	text = text.replace(SECRET_ENV_LINE, (m, lhs: string, value: string) => {
		if (value.startsWith(REDACTED) || /^["']?\$\{?\w+\}?["']?$/.test(value)) return m;
		n++;
		return `${lhs}${REDACTED}`;
	});
	text = text.replace(CANDIDATE, (token) => {
		if (!looksRandom(token)) return token;
		n++;
		return REDACTED;
	});
	return { text, redactions: n };
}

/** True when text still looks like it holds a credential after scrubbing (the file is then skipped). */
export function stillLooksSecret(text: string): boolean {
	return findSecret(text) !== null;
}
