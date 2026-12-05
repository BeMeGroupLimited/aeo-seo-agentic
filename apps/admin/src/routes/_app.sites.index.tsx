import { createFileRoute } from "@tanstack/react-router";
import { Sites } from "@/screens/Sites";

export const Route = createFileRoute("/_app/sites/")({ component: Sites });
