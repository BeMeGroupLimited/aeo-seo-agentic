/** TanStack Query hooks over the engine API. Keys are scoped by site. */
import type { Keyword, KeywordListResponse, KeywordStatus, Site } from "@aeo/contracts";
import { useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { useParams } from "@tanstack/react-router";
import { api } from "./api.ts";

export const keys = {
	session: ["session"] as const,
	authConfig: ["auth-config"] as const,
	sites: ["sites"] as const,
	keywords: (siteId: string, status: KeywordStatus) => ["sites", siteId, "keywords", status] as const,
	keywordsAll: (siteId: string) => ["sites", siteId, "keywords"] as const,
	spend: (siteId: string) => ["sites", siteId, "spend"] as const,
	runs: (siteId: string) => ["sites", siteId, "runs"] as const,
	run: (siteId: string, runId: string) => ["sites", siteId, "run", runId] as const,
	jobs: (siteId: string) => ["sites", siteId, "jobs"] as const,
	posts: (siteId: string) => ["sites", siteId, "posts"] as const,
	post: (siteId: string, postId: string) => ["sites", siteId, "posts", postId] as const,
	digest: (siteId: string) => ["sites", siteId, "digest"] as const,
	store: (siteId: string) => ["sites", siteId, "store"] as const,
	knowledge: (siteId: string) => ["sites", siteId, "knowledge"] as const,
	knowledgeStatus: (siteId: string) => ["sites", siteId, "knowledge", "status"] as const,
	chunks: (siteId: string, source: string, q: string) => ["sites", siteId, "knowledge", "chunks", source, q] as const,
	brandPack: (siteId: string) => ["sites", siteId, "knowledge", "brand-pack"] as const,
	activityRuns: (siteId: string, job: string) => ["sites", siteId, "activity", "runs", job] as const,
	audit: (siteId: string) => ["sites", siteId, "activity", "audit"] as const,
	secrets: (siteId: string) => ["sites", siteId, "secrets"] as const,
};

export const useSession = () => useQuery({ queryKey: keys.session, queryFn: api.me, retry: false, staleTime: 60_000 });
export const useAuthConfig = () => useQuery({ queryKey: keys.authConfig, queryFn: api.authConfig, staleTime: Infinity, retry: false });
export const useSites = () => useQuery({ queryKey: keys.sites, queryFn: api.sites, staleTime: 30_000 });

/** The site named by the `:slug` route param (sites are few; the list is cached). */
export function useCurrentSite(): { site: Site | undefined; sites: Site[]; isPending: boolean; error: Error | null } {
	const { slug } = useParams({ strict: false }) as { slug?: string };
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

export const usePosts = (siteId: string | undefined) =>
	useQuery({ queryKey: keys.posts(siteId ?? "none"), queryFn: () => api.posts(siteId!), enabled: Boolean(siteId), staleTime: 15_000 });

export const usePost = (siteId: string, postId: string) => useQuery({ queryKey: keys.post(siteId, postId), queryFn: () => api.post(siteId, postId), staleTime: 15_000 });

/** While onboarding is under way (started, no brand pack yet, nothing failed), refresh every 5 s so each step shows as it finishes. */
const onboardingBusy = (s: Awaited<ReturnType<typeof api.knowledgeStatus>> | undefined) =>
	Boolean(s && !s.brandPack && s.lastCrawl && ![s.lastCrawl, s.lastCodeRead, s.lastBrandPack].some((r) => r && (r.status === "failed" || r.status === "refused")));

export const useKnowledgeStatus = (siteId: string) =>
	useQuery({
		queryKey: keys.knowledgeStatus(siteId),
		queryFn: () => api.knowledgeStatus(siteId),
		staleTime: 15_000,
		refetchInterval: (q) => (onboardingBusy(q.state.data) ? 5_000 : false),
	});

export const useBrandPack = (siteId: string) => useQuery({ queryKey: keys.brandPack(siteId), queryFn: () => api.brandPack(siteId), staleTime: 30_000 });

export const useStoreStatus = (siteId: string) => useQuery({ queryKey: keys.store(siteId), queryFn: () => api.storeStatus(siteId), staleTime: 60_000 });

export const useSecrets = (siteId: string) => useQuery({ queryKey: keys.secrets(siteId), queryFn: () => api.secrets(siteId), staleTime: 30_000 });

export const useJobs = (siteId: string) => useQuery({ queryKey: keys.jobs(siteId), queryFn: () => api.jobs(siteId), staleTime: 5 * 60_000 });

/**
 * How often a list of runs refreshes: every 3 s while one is queued or running, or just finished
 * (a write queues its check-and-publish right after), else every 30 s. Watching a write in Activity
 * then shows each step as it happens.
 */
export function runsRefetchInterval(runs: readonly { status: string; finishedAt: string | null }[] | undefined): number {
	const now = Date.now();
	const live = (runs ?? []).some((r) => r.status === "queued" || r.status === "running" || (r.finishedAt !== null && now - Date.parse(r.finishedAt) < 20_000));
	return live ? 3_000 : 30_000;
}
