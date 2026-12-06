import { createFileRoute } from "@tanstack/react-router";
import { Keywords, type KeywordTab } from "@/screens/Keywords";

export const Route = createFileRoute("/_app/sites/$slug/keywords")({
	// "To review" is the default and has no param; the others are ?tab=backlog and ?tab=rejected.
	validateSearch: (s: Record<string, unknown>): { tab?: Exclude<KeywordTab, "review"> } => (s.tab === "backlog" || s.tab === "rejected" ? { tab: s.tab } : {}),
	component: Keywords,
});
