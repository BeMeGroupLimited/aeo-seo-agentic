import { canonicalUrl, type Draft, type Site } from "@aeo/contracts";
import { randomUUID } from "node:crypto";
import { systemClock, type Clock } from "../clock.ts";
import { StoreError } from "../errors.ts";
import type { ContentStore, PostRef } from "./content-store.ts";

interface Stored {
	id: string;
	draft: Draft;
	live: boolean;
	updatedAt: Date;
}

/** In-memory ContentStore for tests; kept honest by the shared contract suite. */
export function createMemoryStore(opts: { clock?: Clock } = {}) {
	const clock = opts.clock ?? systemClock;
	const bySite = new Map<string, Map<string, Stored>>();
	const postsOf = (site: Site) => {
		let m = bySite.get(site.id);
		if (!m) bySite.set(site.id, (m = new Map()));
		return m;
	};
	const toRef = (site: Site, s: Stored): PostRef => ({
		id: s.id,
		slug: s.draft.slug,
		title: s.draft.title,
		url: canonicalUrl(site.profile, s.draft.slug),
		updatedAt: s.updatedAt,
	});

	const store: ContentStore & { get(site: Site, id: string): { draft: Draft; live: boolean } | null } = {
		async upsert(site, post) {
			const posts = postsOf(site);
			const existing = [...posts.values()].find((p) => p.draft.slug === post.slug);
			const now = clock.now();
			if (existing) {
				existing.draft = structuredClone(post);
				existing.live = true;
				existing.updatedAt = now;
				return { id: existing.id, url: canonicalUrl(site.profile, post.slug) };
			}
			const id = randomUUID();
			posts.set(id, { id, draft: structuredClone(post), live: true, updatedAt: now });
			return { id, url: canonicalUrl(site.profile, post.slug) };
		},
		async unpublish(site, id) {
			const p = postsOf(site).get(id);
			if (!p) throw new StoreError("store_not_found", `post ${id} not found in store`);
			if (p.live) {
				p.live = false;
				p.updatedAt = clock.now();
			}
		},
		async list(site, since) {
			return [...postsOf(site).values()]
				.filter((p) => p.live && (!since || p.updatedAt >= since))
				.map((p) => toRef(site, p))
				.sort((a, b) => a.slug.localeCompare(b.slug));
		},
		/** Test helper: what the store holds for an id (any state). */
		get(site, id) {
			const p = postsOf(site).get(id);
			return p ? { draft: structuredClone(p.draft), live: p.live } : null;
		},
	};
	return store;
}
export type MemoryStore = ReturnType<typeof createMemoryStore>;
