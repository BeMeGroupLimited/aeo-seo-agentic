/**
 * The inbox layout from the owner's references: a list column and, beside it on desktop, the
 * selected item's detail. The list scrolls with the page; the detail pane stays pinned under
 * the toolbar and scrolls on its own. Phones get the list alone (screens open details in a
 * sheet or on their own page).
 */
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export function SplitView({ list, detail, listLabel, className }: { list: ReactNode; detail: ReactNode; listLabel?: string; className?: string }) {
	return (
		<div className={cn("lg:grid lg:grid-cols-[minmax(22rem,28rem)_minmax(0,1fr)]", className)}>
			<section aria-label={listLabel} className="min-w-0">
				{list}
			</section>
			{/* The detail is an outer card floating on the page; the screen's sections sit inside it as inner cards. */}
			<div className="hidden min-w-0 lg:block">
				<div className="sticky top-[var(--toolbar-h,3.5rem)] h-[calc(100dvh-var(--toolbar-h,3.5rem))] p-3">
					<div className="h-full overflow-y-auto overscroll-contain rounded-[var(--radius-shell)] border border-border bg-shell">{detail}</div>
				</div>
			</div>
		</div>
	);
}

/** What the detail pane shows when nothing is selected. */
export function SplitPlaceholder({ children }: { children: ReactNode }) {
	return <div className="flex h-full items-center justify-center px-8 text-center text-callout text-muted-foreground">{children}</div>;
}
