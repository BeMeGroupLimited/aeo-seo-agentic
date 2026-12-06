import { createFileRoute } from "@tanstack/react-router";
import { Knowledge } from "@/screens/Knowledge";
import { isFilter } from "@/screens/knowledge/sources";

export const Route = createFileRoute("/_app/sites/$slug/knowledge/")({
	validateSearch: (s: Record<string, unknown>): { source?: "human" | "code" | "crawl" | "agent"; q?: string } => ({
		...(isFilter(s.source) && s.source !== "all" ? { source: s.source } : {}),
		...(typeof s.q === "string" && s.q.trim() ? { q: s.q.trim().slice(0, 200) } : {}),
	}),
	component: Knowledge,
});
