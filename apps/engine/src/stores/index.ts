/**
 * Stores module: the ContentStore interface, the in-memory fake and the store
 * resolver. The EmDash implementation (from the M0 spike) plugs in here as
 * `createEmDashStore(...)` and is selected by `profile.store.kind`.
 */
import type { Site } from "@aeo/contracts";
import { NotImplementedError } from "../errors.ts";
import type { SiteSecrets } from "../secrets/index.ts";
import type { ContentStore } from "./content-store.ts";

export type { ContentStore, PostRef } from "./content-store.ts";
export { createMemoryStore, type MemoryStore } from "./memory.ts";

/** Picks the store for a site. Adapters get the site's secrets (e.g. its EmDash Author token). */
export type StoreResolver = (site: Site, secrets: SiteSecrets) => ContentStore;

export const defaultStoreResolver: StoreResolver = (site) => {
	switch (site.profile.store.kind) {
		case "emdash":
			throw new NotImplementedError("the EmDash ContentStore adapter");
	}
};
