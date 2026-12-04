/**
 * Stores module: the ContentStore interface, the in-memory fake and the store
 * resolver. The EmDash implementation (from the M0 spike) plugs in here as
 * `createEmDashStore(...)` and is selected by `profile.store.kind`.
 */
import type { Site } from "@aeo/contracts";
import type { SiteSecrets } from "../secrets/index.ts";
import type { ContentStore } from "./content-store.ts";
import { createEmDashStore, EMDASH_TOKEN_SECRET } from "./emdash/index.ts";

export type { ContentStore, PostRef } from "./content-store.ts";
export { createMemoryStore, type MemoryStore } from "./memory.ts";

/** Picks the store for a site. Adapters get the site's secrets (e.g. its EmDash Author token). */
export type StoreResolver = (site: Site, secrets: SiteSecrets) => ContentStore;

export { createEmDashStore, EMDASH_TOKEN_SECRET, contentModelMapping, type DraftToStoreMapping } from "./emdash/index.ts";

export const defaultStoreResolver: StoreResolver = (site, secrets) => {
	switch (site.profile.store.kind) {
		case "emdash":
			return createEmDashStore({ token: () => secrets.reveal(EMDASH_TOKEN_SECRET) });
	}
};
