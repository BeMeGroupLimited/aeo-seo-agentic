/**
 * ContentStore contract suite (spec seam 2). Run it against every
 * implementation: the in-memory fake here, the EmDash adapter against a real
 * container. The factory returns a store and two sites it may write to.
 */
import { DraftSchema, type Site } from "@aeo/contracts";
import { describe, expect, it } from "vitest";
import type { ContentStore } from "../../src/stores/content-store.ts";
import { sampleDraft } from "../fixtures.ts";

export interface ContentStoreFixture {
	store: ContentStore;
	site: Site;
	otherSite: Site;
	/** Moves the store's notion of time forward by at least a second (a manual clock, or a real wait). */
	tick(): Promise<void>;
	cleanup?(): Promise<void>;
}

export function defineContentStoreContract(name: string, factory: () => Promise<ContentStoreFixture>) {
	const draft = (slug: string, title = slug) => DraftSchema.parse(sampleDraft(slug, title));

	async function withFixture(fn: (f: ContentStoreFixture) => Promise<void>) {
		const f = await factory();
		try {
			await fn(f);
		} finally {
			await f.cleanup?.();
		}
	}

	describe(`ContentStore contract: ${name}`, () => {
		it("publishes a post at its canonical URL on the client domain and lists it", () =>
			withFixture(async ({ store, site }) => {
				const res = await store.upsert(site, draft("first-post", "First post"));
				expect(res.url).toBe(`https://${site.profile.domain}${site.profile.path}/first-post`);
				const list = await store.list(site);
				expect(list).toHaveLength(1);
				expect(list[0]).toMatchObject({ id: res.id, slug: "first-post", title: "First post", url: res.url });
			}));

		it("upserts by slug: same id and URL, new content", () =>
			withFixture(async ({ store, site }) => {
				const a = await store.upsert(site, draft("same-slug", "v1"));
				const b = await store.upsert(site, draft("same-slug", "v2"));
				expect(b).toEqual(a);
				const list = await store.list(site);
				expect(list.map((p) => p.title)).toEqual(["v2"]);
			}));

		it("unpublishes idempotently and republishes on a later upsert", () =>
			withFixture(async ({ store, site }) => {
				const { id } = await store.upsert(site, draft("gone-soon"));
				await store.unpublish(site, id);
				await store.unpublish(site, id);
				expect(await store.list(site)).toEqual([]);
				const again = await store.upsert(site, draft("gone-soon"));
				expect(again.id).toBe(id);
				expect((await store.list(site)).map((p) => p.slug)).toEqual(["gone-soon"]);
			}));

		it("throws for an id the site never had", () =>
			withFixture(async ({ store, site }) => {
				await expect(store.unpublish(site, "00000000-0000-4000-8000-000000000000")).rejects.toThrow();
			}));

		it("filters by since", () =>
			withFixture(async ({ store, site, tick }) => {
				await store.upsert(site, draft("old-post"));
				const since = new Date((await store.list(site))[0]!.updatedAt.getTime() + 1);
				await tick();
				await store.upsert(site, draft("new-post"));
				const list = await store.list(site, since);
				expect(list.map((p) => p.slug)).toEqual(["new-post"]);
			}));

		it("keeps sites apart", () =>
			withFixture(async ({ store, site, otherSite }) => {
				const { id } = await store.upsert(site, draft("mine"));
				expect(await store.list(otherSite)).toEqual([]);
				await expect(store.unpublish(otherSite, id)).rejects.toThrow();
				expect((await store.list(site)).map((p) => p.slug)).toEqual(["mine"]);
			}));
	});
}
