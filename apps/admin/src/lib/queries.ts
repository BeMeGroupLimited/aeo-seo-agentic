/** TanStack Query hooks over the engine API. Keys are scoped by site. */
import type { Keyword, KeywordListResponse, KeywordStatus, Site } from "@aeo/contracts";
import { useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { useParams } from "react-router";
import { api } from "./api.ts";

export const keys = {
	session: ["session"] as const,
	authConfig: ["auth-config"] as const,
	sites: ["sites"] as const,
	keywords: (siteId: string, status: KeywordStatus) => ["sites", siteId, "keywords", status] as const,
	keywordsAll: (siteId: string) => ["sites", siteId, "keywords"] as const,
	spend: (siteId: string) => ["sites", siteId, "spend"] as const,
	runs: (siteId: string) => ["sites", siteId, "runs"] as const,
	jobs: (siteId: string) => ["sites", siteId, "jobs"] as const,
};

export const useSession = () => useQuery({ queryKey: keys.session, queryFn: api.me, retry: false, staleTime: 60_000 });
export const useAuthConfig = () => useQuery({ queryKey: keys.authConfig, queryFn: api.authConfig, staleTime: Infinity, retry: false });
export const useSites = () => useQuery({ queryKey: keys.sites, queryFn: api.sites, staleTime: 30_000 });

/** The site named by the `:slug` route param (sites are few; the list is cached). */
export function useCurrentSite(): { site: Site | undefined; sites: Site[]; isPending: boolean; error: Error | null } {
	const { slug } = useParams();
	const q = useSites();
	const sites = q.data?.sites ?? [];
	return { site: sites.find((s) => s.slug === slug), sites, isPending: q.isPending, error: q.error };
}

export const useKeywords = (siteId: string, status: KeywordStatus) =>
	useQuery({ queryKey: keys.keywords(siteId, status), queryFn: () => api.keywords(siteId, status), staleTime: 15_000 });

/** Counts come with every list; read them from whichever list is cached. */
export function useKeywordCounts(siteId: string | undefined) {
	const q = useQuery({
		queryKey: siteId ? keys.keywords(siteId, "new") : ["noop"],
		queryFn: () => api.keywords(siteId!, "new"),
		enabled: Boolean(siteId),
		staleTime: 15_000,
		select: (d: KeywordListResponse) => d.counts,
	});
	return q.data;
}

/**
 * Optimistic status change: move a keyword between the cached lists and fix
 * the counts, so approve and reject show at once. The server answer replaces
 * it; a failure refetches.
 */
export function moveKeyword(qc: QueryClient, siteId: string, kw: Keyword, to: KeywordStatus) {
	const from = kw.status;
	if (from === to) return;
	const statuses: KeywordStatus[] = ["new", "approved", "rejected", "used"];
	for (const s of statuses) {
		qc.setQueryData<KeywordListResponse>(keys.keywords(siteId, s), (d) => {
			if (!d) return d;
			let list = d.keywords.filter((k) => k.id !== kw.id);
			if (s === to) list = insertRanked(list, { ...kw, status: to }, to);
			const counts = { ...d.counts, [from]: Math.max(0, d.counts[from] - 1), [to]: d.counts[to] + 1 };
			return { keywords: list, counts };
		});
	}
}

function insertRanked(list: Keyword[], kw: Keyword, status: KeywordStatus): Keyword[] {
	if (status === "approved") return [...list, kw]; // backlog: newest approval last
	if (status === "rejected") return [kw, ...list]; // most recent first
	const out = [...list];
	const i = out.findIndex((k) => (k.score ?? 0) < (kw.score ?? 0));
	out.splice(i === -1 ? out.length : i, 0, kw);
	return out;
}

export function useInvalidateSite() {
	const qc = useQueryClient();
	return (siteId: string) => qc.invalidateQueries({ queryKey: ["sites", siteId] });
}
