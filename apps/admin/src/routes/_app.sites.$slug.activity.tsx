import { RUN_STATUSES, type RunStatus } from "@aeo/contracts";
import { createFileRoute } from "@tanstack/react-router";
import { Activity } from "@/screens/Activity";

export interface ActivitySearch {
	tab?: "audit";
	job?: string;
	status?: RunStatus;
}

export const Route = createFileRoute("/_app/sites/$slug/activity")({
	validateSearch: (s: Record<string, unknown>): ActivitySearch => ({
		...(s.tab === "audit" ? { tab: "audit" as const } : {}),
		...(typeof s.job === "string" && s.job ? { job: s.job } : {}),
		...(typeof s.status === "string" && (RUN_STATUSES as readonly string[]).includes(s.status) ? { status: s.status as RunStatus } : {}),
	}),
	component: Activity,
});
