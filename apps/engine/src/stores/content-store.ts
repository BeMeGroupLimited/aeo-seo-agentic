import type { Draft, Site } from "@aeo/contracts";

/** A published post as the store reports it. */
export interface PostRef {
	/** Store-side id (stable across upserts of the same slug). */
	id: string;
	slug: string;
	title: string;
	/** Canonical URL on the client's domain, from the site profile. */
	url: string;
	updatedAt: Date;
}

/**
 * Where published posts live and are rendered (spec "Store contract"). v1 has
 * one EmDash instance per site. Implementations must:
 * - upsert by slug: the same slug keeps the same id and URL, and an upsert
 *   after unpublish makes the post live again;
 * - make `unpublish` idempotent for known ids and throw StoreError
 *   (`store_not_found`) for ids the site never had;
 * - list only live posts of that site, optionally those updated at or after `since`;
 * - never let one site's credentials read or change another site's posts.
 * No methods beyond the spec's three are needed for publishing yet.
 */
export interface ContentStore {
	upsert(site: Site, post: Draft): Promise<{ id: string; url: string }>;
	unpublish(site: Site, id: string): Promise<void>;
	list(site: Site, since?: Date): Promise<PostRef[]>;
}
