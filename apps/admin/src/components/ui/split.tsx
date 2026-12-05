/**
 * The inbox layout from the owner's references: a list column and, beside it on desktop, the
 * selected item's detail. The list scrolls with the page; the detail pane stays pinned under
 * the toolbar and scrolls on its own. Phones get the list alone (screens open details in a
 * sheet or on their own page).
 */
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { ShellHeader } from "./group.tsx";

export function SplitView({ list, detail, listLabel, detailLabel, detailAction, className }: { list: ReactNode; detail: ReactNode; listLabel?: string; detailLabel?: ReactNode; detailAction?: ReactNode; className?: string }) {
	return (
		<div className={cn("lg:grid lg:grid-cols-[minmax(22rem,28rem)_minmax(0,1fr)]", className)}>
			<section aria-label={listLabel} className="min-w-0">
				{list}
			</section>
			{/* Card on card: an outer card with a label band on top and a thin rim elsewhere, holding the detail on an inner card that scrolls. */}
			<div className="hidden min-w-0 lg:block">
				<div className="sticky top-[var(--toolbar-h,3.5rem)] h-[calc(100dvh-var(--toolbar-h,3.5rem))] p-3">
					<div className={cn("shell flex h-full flex-col", !detailLabel && "pt-1.5")}>
						{detailLabel ? <ShellHeader title={detailLabel} action={detailAction} /> : null}
						<div className="surface min-h-0 flex-1 overflow-y-auto overscroll-contain">{detail}</div>
					</div>
				</div>
			</div>
		</div>
	);
}

/** What the detail pane shows when nothing is selected. */
export function SplitPlaceholder({ children }: { children: ReactNode }) {
	return <div className="flex h-full items-center justify-center px-8 text-center text-callout text-muted-foreground">{children}</div>;
}
