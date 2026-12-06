import { createFileRoute } from "@tanstack/react-router";
import { BrandPack } from "@/screens/BrandPack";

export const Route = createFileRoute("/_app/sites/$slug/knowledge/brand-pack")({ component: BrandPack });
