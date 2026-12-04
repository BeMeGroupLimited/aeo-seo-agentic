import { and, eq, gt, isNull, lt, or } from "drizzle-orm";
import type { Executor } from "../client.ts";
import { operators, sessions } from "../schema.ts";

/** Operators and sessions are KDI staff records, not site-owned. */
export function operatorsRepo(ex: Executor) {
	return {
		async findByEmail(email: string) {
			const [row] = await ex.select().from(operators).where(eq(operators.email, email.toLowerCase()));
			return row ?? null;
		},
		async create(o: { email: string; totpSecret: string }) {
			const [row] = await ex
				.insert(operators)
				.values({ email: o.email.toLowerCase(), totpSecret: o.totpSecret })
				.onConflictDoUpdate({ target: operators.email, set: { totpSecret: o.totpSecret, lastTotpStep: null } })
				.returning();
			return row!;
		},
		/** Record a successful login; refuses (returns false) if the step was already used. */
		async recordLogin(id: string, totpStep: number | null, at: Date): Promise<boolean> {
			if (totpStep === null) {
				await ex.update(operators).set({ lastLoginAt: at }).where(eq(operators.id, id));
				return true;
			}
			const rows = await ex
				.update(operators)
				.set({ lastLoginAt: at, lastTotpStep: totpStep })
				.where(and(eq(operators.id, id), or(isNull(operators.lastTotpStep), lt(operators.lastTotpStep, totpStep))))
				.returning({ step: operators.lastTotpStep });
			return rows.length > 0;
		},
	};
}

export function sessionsRepo(ex: Executor) {
	return {
		async create(s: { tokenHash: string; operatorId: string; expiresAt: Date; userAgent: string | null }) {
			await ex.insert(sessions).values(s);
		},
		async findValid(tokenHash: string, now: Date) {
			const [row] = await ex
				.select({ operatorId: sessions.operatorId, email: operators.email, disabled: operators.disabled, expiresAt: sessions.expiresAt })
				.from(sessions)
				.innerJoin(operators, eq(operators.id, sessions.operatorId))
				.where(and(eq(sessions.tokenHash, tokenHash), gt(sessions.expiresAt, now)));
			return row && !row.disabled ? row : null;
		},
		async delete(tokenHash: string) {
			await ex.delete(sessions).where(eq(sessions.tokenHash, tokenHash));
		},
		async deleteExpired(now: Date) {
			await ex.delete(sessions).where(lt(sessions.expiresAt, now));
		},
	};
}
