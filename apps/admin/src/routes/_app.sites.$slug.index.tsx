import { createFileRoute } from "@tanstack/react-router";
import { Overview } from "@/screens/Overview";

export const Route = createFileRoute("/_app/sites/$slug/")({ component: Overview });
