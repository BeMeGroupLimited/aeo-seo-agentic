import { createFileRoute, Navigate } from "@tanstack/react-router";
import { RequireSession, requireSession } from "@/components/shell/RequireSession";
import { ErrorState } from "@/components/ui/states";
import { useSites } from "@/lib/queries";
import { useDocumentTitle } from "@/lib/title";

export const Route = createFileRoute("/")({ beforeLoad: ({ context, location }) => requireSession(context.queryClient, location.href), component: Home });

/** "/" opens the site worked on last, else the first one, else the site list. */
function Home() {
	return (
		<RequireSession>
			<Pick />
		</RequireSession>
	);
}

function Pick() {
	const sites = useSites();
	useDocumentTitle("Sites");
	if (sites.isPending) return <div className="min-h-dvh" aria-busy="true" />;
	const last = localStorage.getItem("kdi.lastSite");
	const first = sites.data?.sites.find((s) => s.slug === last) ?? sites.data?.sites[0];
	if (first) return <Navigate to="/sites/$slug" params={{ slug: first.slug }} replace />;
	if (sites.error)
		return (
			<main className="grid min-h-dvh place-items-center">
				<ErrorState what="your sites" onRetry={() => sites.refetch()} retrying={sites.isFetching} />
			</main>
		);
	return <Navigate to="/sites" replace />;
}
