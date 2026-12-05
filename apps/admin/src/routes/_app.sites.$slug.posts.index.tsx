import { createFileRoute } from "@tanstack/react-router";
import { Posts, TAB_IDS, type TabId } from "@/screens/Posts";

export const Route = createFileRoute("/_app/sites/$slug/posts/")({
	validateSearch: (s: Record<string, unknown>): { tab?: TabId } => (TAB_IDS.includes(s.tab as TabId) ? { tab: s.tab as TabId } : {}),
	component: Posts,
});
