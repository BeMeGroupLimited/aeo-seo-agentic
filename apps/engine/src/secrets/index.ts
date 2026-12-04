/**
 * Secrets module: per-site encrypted secrets (store tokens, Search Console,
 * GA4, GitHub). Values are revealed only to adapters (store clients, API
 * clients); never pass them to the model router or into prompts.
 *
 * Public interface:
 *   createSecrets({ db, envelope }) → { forSite(siteId), rotateAll() }
 *   forSite(siteId).put(kind, value) / reveal(kind) / list() / delete(kind) / rotate()
 */
import type { Database } from "../db/scoped.ts";
import type { Envelope } from "./envelope.ts";

export { createEnvelope, generateMasterKey, parseKeyring, type Envelope, type Keyring } from "./envelope.ts";

const aadFor = (siteId: string, kind: string) => `site|${siteId}|${kind}`;

export function createSecrets(deps: { db: Database; envelope: Envelope }) {
	const { db, envelope } = deps;
	function forSite(siteId: string) {
		const repo = db.forSite(siteId).secrets;
		return {
			async put(kind: string, value: string): Promise<void> {
				const { sealed, keyVersion } = envelope.seal(value, aadFor(siteId, kind));
				await repo.upsert({ kind, ciphertext: sealed, keyVersion });
			},
			/** For adapters only. */
			async reveal(kind: string): Promise<string | null> {
				const row = await repo.get(kind);
				return row ? envelope.open(row.ciphertext, aadFor(siteId, kind)) : null;
			},
			async list() {
				return repo.list();
			},
			async delete(kind: string) {
				return repo.delete(kind);
			},
			/** Re-wrap every secret of this site that is not on the current master key. */
			async rotate(): Promise<number> {
				const stale = await repo.listNotAtVersion(envelope.currentVersion);
				for (const s of stale) {
					const { sealed, keyVersion } = envelope.rewrap(s.ciphertext, aadFor(siteId, s.kind));
					await repo.upsert({ kind: s.kind, ciphertext: sealed, keyVersion });
				}
				return stale.length;
			},
		};
	}
	return {
		forSite,
		async rotateAll(): Promise<number> {
			let n = 0;
			for (const site of await db.sites.list()) n += await forSite(site.id).rotate();
			return n;
		},
	};
}
export type Secrets = ReturnType<typeof createSecrets>;
export type SiteSecrets = ReturnType<Secrets["forSite"]>;
