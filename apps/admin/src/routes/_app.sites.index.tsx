import { createFileRoute } from "@tanstack/react-router";
import { Sites } from "@/screens/Sites";

/** `?add=1` opens the Add site dialog (the sidebar's "+" and the search menu link here). */
export const Route = createFileRoute("/_app/sites/")({
	validateSearch: (s: Record<string, unknown>): { add?: 1 } => (s.add === 1 || s.add === "1" ? { add: 1 } : {}),
	component: Sites,
});
