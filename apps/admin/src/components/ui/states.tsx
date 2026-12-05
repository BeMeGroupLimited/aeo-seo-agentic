/**
 * Empty, error and loading states. Each says what this place is or what failed, and
 * offers the one action that moves things forward.
 */
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { Button } from "./button.tsx";
import type { IconSvgElement } from "./icon.tsx";
import { Icon } from "./icon.tsx";

export function EmptyState({ icon, title, children, action, className }: { icon?: IconSvgElement; title: ReactNode; children?: ReactNode; action?: ReactNode; className?: string }) {
	return (
		<div className={cn("flex flex-col items-center px-6 py-12 text-center", className)}>
			{icon ? (
				<span aria-hidden="true" className="mb-3 inline-flex size-10 items-center justify-center rounded-[10px] border border-border bg-card text-muted-foreground shadow-control">
					<Icon icon={icon} size={20} strokeWidth={1.75} />
				</span>
			) : null}
			<p className="text-body font-semibold text-foreground">{title}</p>
			{children ? <div className="mt-1 max-w-[44ch] text-callout text-muted-foreground">{children}</div> : null}
			{action ? <div className="mt-4 flex flex-wrap justify-center gap-2">{action}</div> : null}
		</div>
	);
}

/** "Couldn't load X." plus a retry. Inline inside a group or as a whole page. */
export function ErrorState({ what, detail, onRetry, retrying, className }: { what: string; detail?: ReactNode; onRetry?: () => void; retrying?: boolean; className?: string }) {
	return (
		<div role="alert" className={cn("flex flex-col items-center px-6 py-10 text-center", className)}>
			<p className="text-body font-semibold text-foreground">Couldn't load {what}</p>
			<p className="mt-1 max-w-[44ch] text-callout text-muted-foreground">{detail ?? "Check that the engine is running, then try again."}</p>
			{onRetry ? (
				<Button className="mt-4" size="sm" onClick={onRetry} busy={retrying}>
					Try again
				</Button>
			) : null}
		</div>
	);
}

/** Skeleton rows shaped like the rows that will arrive, so nothing jumps. */
export function SkeletonRows({ count = 4, label, lines = 2 }: { count?: number; label: string; lines?: 1 | 2 }) {
	return (
		<div aria-busy="true" aria-label={label} role="status">
			{Array.from({ length: count }, (_, i) => (
				<div key={i} aria-hidden="true" className="relative flex min-h-11 items-center gap-3 px-3.5 py-2.5 before:absolute before:inset-x-0 before:start-3.5 before:top-0 before:h-px before:bg-separator first:before:hidden">
					<div className="flex-1 space-y-2">
						<div className="skeleton h-3.5" style={{ width: `${62 - ((i * 17) % 30)}%` }} />
						{lines === 2 ? <div className="skeleton h-3 w-1/4" /> : null}
					</div>
					<div className="skeleton h-5 w-14" />
				</div>
			))}
		</div>
	);
}
