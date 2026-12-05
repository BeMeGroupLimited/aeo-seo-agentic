import { createFileRoute } from "@tanstack/react-router";
import { SignIn } from "@/screens/SignIn";

export const Route = createFileRoute("/sign-in")({
	validateSearch: (s: Record<string, unknown>): { next?: string } => (typeof s.next === "string" && s.next.startsWith("/") ? { next: s.next } : {}),
	component: SignIn,
});
