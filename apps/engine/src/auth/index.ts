/**
 * Operator auth: email + TOTP code, then an opaque session token in an
 * httpOnly cookie (only its SHA-256 is stored). Codes are accepted once
 * (replay protection by TOTP time step). Login attempts are rate-limited per
 * email and per client address.
 */
import { createHash, randomBytes } from "node:crypto";
import { generate, generateSecret, generateURI, verify } from "otplib";
import type { Clock } from "../clock.ts";
import type { Database } from "../db/scoped.ts";
import type { Envelope } from "../secrets/envelope.ts";

export const SESSION_COOKIE = "aeo_session";
const ISSUER = "KDI AEO engine";
const aadFor = (email: string) => `operator|${email.toLowerCase()}`;
const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");

export interface AuthConfig {
	sessionTtlMs: number;
	/** Max login attempts per email within the window. */
	loginAttempts: number;
	/** Max login attempts per client address within the window (several operators may share an office address). */
	clientAttempts: number;
	loginWindowMs: number;
}

export const DEFAULT_AUTH_CONFIG: AuthConfig = { sessionTtlMs: 12 * 3600_000, loginAttempts: 5, clientAttempts: 30, loginWindowMs: 15 * 60_000 };

/** Fixed-window limiter kept in memory (one API process in v1). */
function createLimiter(limit: number, windowMs: number, clock: Clock) {
	const hits = new Map<string, { count: number; resetAt: number }>();
	return {
		/** Returns false when the key is over its limit. */
		take(key: string): boolean {
			const now = clock.now().getTime();
			const h = hits.get(key);
			if (!h || h.resetAt <= now) {
				hits.set(key, { count: 1, resetAt: now + windowMs });
				return true;
			}
			h.count++;
			return h.count <= limit;
		},
		reset(key: string) {
			hits.delete(key);
		},
	};
}

export function createAuth(deps: { db: Database; envelope: Envelope; clock: Clock; config?: Partial<AuthConfig> }) {
	const { db, envelope, clock } = deps;
	const config = { ...DEFAULT_AUTH_CONFIG, ...deps.config };
	const emailLimiter = createLimiter(config.loginAttempts, config.loginWindowMs, clock);
	const clientLimiter = createLimiter(config.clientAttempts, config.loginWindowMs, clock);
	const epoch = () => Math.floor(clock.now().getTime() / 1000);

	async function startSession(operatorId: string, userAgent: string | null) {
		const token = randomBytes(32).toString("base64url");
		const expiresAt = new Date(clock.now().getTime() + config.sessionTtlMs);
		await db.sessions.create({ tokenHash: hashToken(token), operatorId, expiresAt, userAgent });
		return { token, expiresAt };
	}

	return {
		config,
		/** Create (or reset) an operator; returns the otpauth URI to scan into an authenticator app. */
		async createOperator(email: string): Promise<{ otpauthUri: string; secret: string }> {
			const secret = generateSecret();
			const { sealed } = envelope.seal(secret, aadFor(email));
			await db.operators.create({ email, totpSecret: sealed });
			return { otpauthUri: generateURI({ issuer: ISSUER, label: email.toLowerCase(), secret }), secret };
		},

		/** The otpauth URI of an existing operator, to add it to an authenticator app again (local demo only). */
		async otpauthUri(email: string): Promise<string> {
			const op = await db.operators.findByEmail(email);
			if (!op) throw new Error(`no operator ${email}`);
			return generateURI({ issuer: ISSUER, label: op.email.toLowerCase(), secret: envelope.open(op.totpSecret, aadFor(op.email)) });
		},

		/** The current code for an operator (local demo and tests only; the CLI refuses in production). */
		async currentCode(email: string): Promise<string> {
			const op = await db.operators.findByEmail(email);
			if (!op) throw new Error(`no operator ${email}`);
			return generate({ secret: envelope.open(op.totpSecret, aadFor(op.email)), epoch: epoch() });
		},

		/**
		 * Verify email + code. Returns a session or a reason. `clientKey` is the
		 * caller's address, used for rate limiting alongside the email.
		 */
		async login(input: { email: string; code: string; clientKey: string; userAgent: string | null }): Promise<
			{ ok: true; token: string; expiresAt: Date; operator: { id: string; email: string } } | { ok: false; reason: "rate_limited" | "invalid" }
		> {
			const email = input.email.toLowerCase();
			const emailOk = emailLimiter.take(email);
			const clientOk = clientLimiter.take(input.clientKey);
			if (!emailOk || !clientOk) return { ok: false, reason: "rate_limited" };

			const op = await db.operators.findByEmail(email);
			if (!op || op.disabled) return { ok: false, reason: "invalid" };
			const secret = envelope.open(op.totpSecret, aadFor(op.email));
			const result = await verify({
				secret,
				token: input.code,
				epoch: epoch(),
				epochTolerance: 30,
				...(op.lastTotpStep !== null ? { afterTimeStep: op.lastTotpStep } : {}),
			});
			if (!result.valid) return { ok: false, reason: "invalid" };
			const step = "timeStep" in result && typeof result.timeStep === "number" ? result.timeStep : null;
			if (!(await db.operators.recordLogin(op.id, step, clock.now()))) return { ok: false, reason: "invalid" };
			emailLimiter.reset(email);
			const s = await startSession(op.id, input.userAgent);
			return { ok: true, ...s, operator: { id: op.id, email: op.email } };
		},

		/** One-click login for local demos; the HTTP layer only exposes it when dev login is enabled. */
		async devLogin(userAgent: string | null) {
			const email = "dev@localhost.test";
			let op = await db.operators.findByEmail(email);
			if (!op) {
				await this.createOperator(email);
				op = (await db.operators.findByEmail(email))!;
			}
			const s = await startSession(op.id, userAgent);
			return { ...s, operator: { id: op.id, email: op.email } };
		},

		async session(token: string | undefined) {
			if (!token) return null;
			const row = await db.sessions.findValid(hashToken(token), clock.now());
			return row ? { id: row.operatorId, email: row.email } : null;
		},

		async logout(token: string | undefined) {
			if (token) await db.sessions.delete(hashToken(token));
		},
	};
}
export type Auth = ReturnType<typeof createAuth>;

/**
 * Dev login is allowed only when explicitly enabled, outside production, and
 * when the API listens on 127.0.0.1 alone.
 */
export function devLoginAllowed(env: { ADMIN_DEV_LOGIN?: string; NODE_ENV?: string }, bindHost: string): boolean {
	return env.ADMIN_DEV_LOGIN === "1" && env.NODE_ENV !== "production" && bindHost === "127.0.0.1";
}
