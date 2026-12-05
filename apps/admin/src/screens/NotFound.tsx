import { Link } from "@tanstack/react-router";
import { buttonClass } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/states";
import { useDocumentTitle } from "@/lib/title";

export function NotFound() {
	useDocumentTitle("Not found");
	return (
		<main className="grid min-h-dvh place-items-center px-6">
			<EmptyState
				title="This page doesn't exist"
				action={
					<Link to="/" className={buttonClass("primary")}>
						Go to your sites
					</Link>
				}
			>
				The link may be old, or the site it belonged to was removed.
			</EmptyState>
		</main>
	);
}
