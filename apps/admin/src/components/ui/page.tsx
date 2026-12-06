/**
 * A screen: a sticky toolbar with the title (and, under another screen, a breadcrumb back
 * to it), the subtitle beside it and the screen's actions on the trailing side, over a
 * hairline. Content scrolls beneath the translucent bar. Content is left-aligned to the
 * title, like a macOS document window.
 */
import { Link, type LinkProps } from "@tanstack/react-router";
import { ArrowRight01Icon } from "@hugeicons/core-free-icons";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { Icon } from "./icon.tsx";

export interface PageProps {
	title: ReactNode;
	/** The title as plain text when `title` holds markup (kept for callers; the bar shows `title`). */
	compactTitle?: string;
	subtitle?: ReactNode;
	/** Controls on the trailing side of the toolbar. */
	actions?: ReactNode;
	/** The screen above this one, shown as a breadcrumb ("Posts ›"). */
	back?: { label: string } & Pick<LinkProps, "to" | "params" | "search">;
	/** Content width: "text" for reading and forms, "default", "wide" for tables. */
	width?: "text" | "default" | "wide";
	children: ReactNode;
	busy?: boolean;
	/** Content runs edge to edge under the toolbar (for SplitView screens). */
	flush?: boolean;
}

export const pageWidth = { text: "max-w-[46rem]", default: "max-w-[84rem]", wide: "max-w-[96rem]" } as const;

export function Page({ title, subtitle, actions, back, width = "default", children, busy, flush }: PageProps) {
	return (
		// --toolbar-h: the toolbar's height on desktop (one 56px row plus its hairline), for panes pinned under it.
		<div aria-busy={busy || undefined} className={cn("min-h-dvh [--toolbar-h:3.5625rem]", flush ? "pb-24 lg:pb-0" : "pb-28 lg:pb-16")}>
			<header className="material-chrome sticky top-0 z-30 border-b border-border">
				<div className={cn("flex min-h-14 flex-wrap items-center gap-x-4 gap-y-2 px-5 py-2.5", !flush && "lg:px-8")}>
					{/* Title, breadcrumb and subtitle share one baseline. */}
					<div className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-3 gap-y-1">
						{back ? (
							<nav aria-label="Breadcrumb" className="flex min-w-0 items-baseline gap-1.5">
								<Link to={back.to} params={back.params} search={back.search} className="rounded-md px-1 py-0.5 -mx-1 text-large-title font-normal text-muted-foreground outline-none transition-colors hover:text-foreground">
									{back.label}
								</Link>
								<Icon icon={ArrowRight01Icon} size={16} strokeWidth={2} className="shrink-0 self-center text-muted-foreground/70 rtl:-scale-x-100" />
							</nav>
						) : null}
						<h1 className="min-w-0 truncate font-display text-large-title text-foreground">{title}</h1>
						{subtitle ? <div className="flex min-w-0 flex-wrap items-baseline gap-x-2.5 gap-y-1 text-callout text-muted-foreground">{subtitle}</div> : null}
					</div>
					{actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
				</div>
			</header>
			{flush ? children : <div className={cn("px-5 pt-6 lg:px-8 lg:pt-7", pageWidth[width])}>{children}</div>}
		</div>
	);
}
