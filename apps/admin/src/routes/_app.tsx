import { createFileRoute } from "@tanstack/react-router";
import { RequireSession, requireSession } from "@/components/shell/RequireSession";
import { Shell } from "@/components/shell/Shell";
import { NotFound } from "@/screens/NotFound";

/** Every signed-in screen sits in the shell. */
export const Route = createFileRoute("/_app")({
	beforeLoad: ({ context, location }) => requireSession(context.queryClient, location.href),
	component: () => (
		<RequireSession>
			<Shell />
		</RequireSession>
	),
	notFoundComponent: NotFound,
});
