import { redirect, useRouter } from "@tanstack/react-router";
import type { QueryClient } from "@tanstack/react-query";
import { useEffect, type ReactNode } from "react";
import { api } from "@/lib/api";
import { keys, useSession } from "@/lib/queries";

/**
 * Route guard for signed-in screens (used in `beforeLoad`): without a session, go to sign-in
 * and come back to `href` after.
 */
export async function requireSession(queryClient: QueryClient, href: string) {
	try {
		await queryClient.ensureQueryData({ queryKey: keys.session, queryFn: api.me, staleTime: 60_000 });
	} catch {
		throw redirect({ to: "/sign-in", search: { next: href }, replace: true });
	}
}

/** The same check while a screen is open, for a session that ends mid-use. Navigates once. */
export function RequireSession({ children }: { children: ReactNode }) {
	const session = useSession();
	const router = useRouter();
	const lost = Boolean(session.error);
	useEffect(() => {
		if (lost) void router.navigate({ to: "/sign-in", search: { next: window.location.pathname + window.location.search }, replace: true });
	}, [lost, router]);
	if (session.isPending || lost) return <div className="min-h-dvh" aria-busy="true" />;
	return children;
}
