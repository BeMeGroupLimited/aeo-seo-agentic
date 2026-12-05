import { createFileRoute } from "@tanstack/react-router";
import { PostPage } from "@/screens/PostPage";

export const Route = createFileRoute("/_app/sites/$slug/posts/$postId")({
	validateSearch: (s: Record<string, unknown>): { edit?: 1 } => (s.edit === 1 || s.edit === "1" ? { edit: 1 } : {}),
	component: PostPage,
});
