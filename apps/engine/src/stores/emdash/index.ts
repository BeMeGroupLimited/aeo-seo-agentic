/**
 * EmDash ContentStore adapter. Talks REST to the site's own EmDash through
 * the engine-internal hop (`profile.store.baseUrl`, e.g.
 * `http://engine-edge-internal/s/<site>` → `<baseUrl>/_emdash/api/...`) with
 * the site's Author-role token (secret `emdash-author-token`), never Admin.
 *
 *   upsert    = create or update by slug, then publish
 *   unpublish = EmDash unpublish (back to draft; the public page 404s)
 *   list      = published posts, optionally updated at or after `since`
 *
 * The token is read from the site's secrets on each call and only ever sent
 * as the Authorization header (never logged, never in errors or prompts).
 */
import { canonicalUrl, type Draft, type Site } from "@aeo/contracts";
import { StoreError } from "../../errors.ts";
import type { ContentStore, PostRef } from "../content-store.ts";
import { contentModelMapping, type DraftToStoreMapping } from "./mapping.ts";

export { contentModelMapping, toPortableText, type DraftToStoreMapping, type StoreEntry } from "./mapping.ts";

export const EMDASH_TOKEN_SECRET = "emdash-author-token";

export interface EmDashStoreOptions {
	/** The site's Author token (e.g. `() => secrets.reveal("emdash-author-token")`). */
	token: () => Promise<string | null>;
	mapping?: DraftToStoreMapping;
	fetch?: typeof fetch;
	timeoutMs?: number;
}

interface Item {
	id: string;
	slug: string | null;
	status: string;
	data: Record<string, unknown>;
	updatedAt: string;
}

export function createEmDashStore(opts: EmDashStoreOptions): ContentStore {
	const mapping = opts.mapping ?? contentModelMapping;
	const doFetch = opts.fetch ?? fetch;
	const timeoutMs = opts.timeoutMs ?? 20_000;

	async function api(site: Site, method: string, path: string, body?: unknown): Promise<{ status: number; json: any }> {
		const base = site.profile.store.baseUrl;
		if (!base) throw new StoreError("store_unavailable", `site ${site.slug} has no store.baseUrl`);
		const token = await opts.token();
		if (!token) throw new StoreError("store_forbidden", `site ${site.slug} has no ${EMDASH_TOKEN_SECRET} secret`);
		let res: Response;
		try {
			res = await doFetch(`${base.replace(/\/+$/, "")}/_emdash/api${path}`, {
				method,
				headers: { authorization: `Bearer ${token}`, ...(body === undefined ? {} : { "content-type": "application/json" }) },
				body: body === undefined ? undefined : JSON.stringify(body),
				signal: AbortSignal.timeout(timeoutMs),
			});
		} catch (err) {
			throw new StoreError("store_unavailable", `EmDash for ${site.slug} is unreachable: ${(err as Error).message}`, true);
		}
		const text = await res.text();
		let json: any = null;
		try {
			json = text ? JSON.parse(text) : null;
		} catch {
			json = null;
		}
		if (res.status === 401 || res.status === 403) throw new StoreError("store_forbidden", `EmDash refused ${method} ${path} for ${site.slug} (${res.status} ${json?.error?.code ?? ""})`);
		if (res.status >= 500) throw new StoreError("store_unavailable", `EmDash ${method} ${path} failed for ${site.slug} (${res.status})`, true);
		return { status: res.status, json };
	}

	function expectOk(r: { status: number; json: any }, what: string): any {
		if (r.status >= 200 && r.status < 300) return r.json?.data;
		throw new StoreError("store_unavailable", `EmDash ${what} failed (${r.status} ${r.json?.error?.code ?? ""}: ${String(r.json?.error?.message ?? "").slice(0, 200)})`);
	}

	async function find(site: Site, collection: string, idOrSlug: string): Promise<Item | null> {
		const r = await api(site, "GET", `/content/${collection}/${encodeURIComponent(idOrSlug)}`);
		if (r.status === 404) return null;
		return expectOk(r, "get").item as Item;
	}

	return {
		async upsert(site: Site, post: Draft) {
			const entry = mapping.toEntry(site, post);
			const existing = await find(site, entry.collection, entry.slug);
			let id: string;
			if (existing) {
				id = existing.id;
				expectOk(await api(site, "PUT", `/content/${entry.collection}/${id}`, { data: entry.data, slug: entry.slug, seo: entry.seo }), "update");
			} else {
				const created = expectOk(await api(site, "POST", `/content/${entry.collection}`, { slug: entry.slug, data: entry.data, seo: entry.seo }), "create");
				id = created.item.id;
			}
			expectOk(await api(site, "POST", `/content/${entry.collection}/${id}/publish`), "publish");
			return { id, url: canonicalUrl(site.profile, entry.slug) };
		},

		async unpublish(site: Site, id: string) {
			const collection = mapping.collection;
			const item = await find(site, collection, id);
			if (!item || item.id !== id) throw new StoreError("store_not_found", `post ${id} not found in the store`);
			if (item.status !== "published") return;
			expectOk(await api(site, "POST", `/content/${collection}/${id}/unpublish`), "unpublish");
		},

		async list(site: Site, since?: Date): Promise<PostRef[]> {
			const out: PostRef[] = [];
			let cursor: string | undefined;
			for (let page = 0; page < 50; page++) {
				const q = new URLSearchParams({ status: "published", limit: "100" });
				if (cursor) q.set("cursor", cursor);
				const data = expectOk(await api(site, "GET", `/content/${mapping.collection}?${q}`), "list");
				for (const it of (data?.items ?? []) as Item[]) {
					if (it.status !== "published" || !it.slug) continue;
					const updatedAt = new Date(it.updatedAt);
					if (since && updatedAt < since) continue;
					out.push({ id: it.id, slug: it.slug, title: mapping.titleOf(it.data ?? {}), url: canonicalUrl(site.profile, it.slug), updatedAt });
				}
				cursor = data?.nextCursor;
				if (!cursor) break;
			}
			return out.sort((a, b) => a.slug.localeCompare(b.slug));
		},
	};
}
