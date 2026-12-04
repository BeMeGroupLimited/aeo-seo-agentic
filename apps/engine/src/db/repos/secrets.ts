import { and, eq, ne } from "drizzle-orm";
import type { Executor } from "../client.ts";
import { secrets } from "../schema.ts";

/** Ciphertext storage only; encryption lives in src/secrets. */
export function secretsRepo(ex: Executor, siteId: string) {
	const kindIs = (kind: string) => and(eq(secrets.siteId, siteId), eq(secrets.kind, kind));
	return {
		async upsert(s: { kind: string; ciphertext: string; keyVersion: number }): Promise<void> {
			await ex
				.insert(secrets)
				.values({ siteId, ...s })
				.onConflictDoUpdate({
					target: [secrets.siteId, secrets.kind],
					set: { ciphertext: s.ciphertext, keyVersion: s.keyVersion, updatedAt: new Date() },
				});
		},
		async get(kind: string): Promise<{ ciphertext: string; keyVersion: number } | null> {
			const [row] = await ex.select({ ciphertext: secrets.ciphertext, keyVersion: secrets.keyVersion }).from(secrets).where(kindIs(kind));
			return row ?? null;
		},
		async list(): Promise<{ kind: string; keyVersion: number; updatedAt: Date }[]> {
			return ex
				.select({ kind: secrets.kind, keyVersion: secrets.keyVersion, updatedAt: secrets.updatedAt })
				.from(secrets)
				.where(eq(secrets.siteId, siteId))
				.orderBy(secrets.kind);
		},
		async listNotAtVersion(version: number): Promise<{ kind: string; ciphertext: string; keyVersion: number }[]> {
			return ex
				.select({ kind: secrets.kind, ciphertext: secrets.ciphertext, keyVersion: secrets.keyVersion })
				.from(secrets)
				.where(and(eq(secrets.siteId, siteId), ne(secrets.keyVersion, version)));
		},
		async delete(kind: string): Promise<boolean> {
			const rows = await ex.delete(secrets).where(kindIs(kind)).returning({ kind: secrets.kind });
			return rows.length > 0;
		},
	};
}
