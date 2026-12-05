/**
 * A section, card on card: an outer card (shell) holds the section's header and, inside it,
 * the content on an inner card (surface). The rim is 6px on the sides and bottom; the top is a
 * 40px label band. Header text and inner-card content share one edge (16px into the inner
 * card). Rows are divided by hairlines that start where the text does.
 */
import { Link, type LinkProps } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { ArrowRight01Icon } from "@hugeicons/core-free-icons";
import { cn } from "@/lib/utils";
import { Icon } from "./icon.tsx";

/**
 * The label band at the top of an outer card: a quiet 13px label, and an optional action or
 * note on the trailing side. 40px tall, the only side of the outer card with more than its rim.
 */
export function ShellHeader({ title, titleId, action }: { title?: ReactNode; titleId?: string; action?: ReactNode }) {
	return (
		<div className="flex h-10 items-center justify-between gap-3 px-4">
			{title ? (
				<h2 id={titleId} className="truncate text-callout font-medium text-muted-foreground">
					{title}
				</h2>
			) : (
				<span />
			)}
			{action ? <div className="flex min-w-0 shrink-0 items-center text-footnote text-muted-foreground">{action}</div> : null}
		</div>
	);
}

export function Group({
	title,
	titleId,
	action,
	footer,
	children,
	className,
	bodyClassName,
}: {
	title?: ReactNode;
	titleId?: string;
	/** A small control or note on the header's trailing side, e.g. "All activity". */
	action?: ReactNode;
	footer?: ReactNode;
	children: ReactNode;
	className?: string;
	bodyClassName?: string;
}) {
	return (
		<section className={cn("shell min-w-0", !(title || action) && "pt-1.5", className)} aria-labelledby={title && titleId ? titleId : undefined}>
			{title || action ? <ShellHeader title={title} titleId={titleId} action={action} /> : null}
			<div className={cn("surface overflow-hidden", bodyClassName)}>{children}</div>
			{footer ? <div className="px-4 pb-1 pt-2 text-footnote text-muted-foreground">{footer}</div> : null}
		</section>
	);
}

const rowBase =
	"relative flex min-h-11 w-full items-center gap-3 px-4 py-2 text-start before:pointer-events-none before:absolute before:inset-x-0 before:top-0 before:h-px before:bg-separator first:before:hidden pointer-coarse:min-h-12";
// One inner edge for every surface: content starts 16px in, and hairlines start where the text does.
const inset = "before:start-[var(--row-inset,1rem)]";

/** A static row. `leading` is usually a Tile; it moves the hairline to the text edge. */
export function Row({ leading, title, detail, trailing, className, children }: { leading?: ReactNode; title?: ReactNode; detail?: ReactNode; trailing?: ReactNode; className?: string; children?: ReactNode }) {
	return (
		<div className={cn(rowBase, inset, leading ? "[--row-inset:3.25rem]" : null, className)}>
			{leading}
			{children ?? <RowText title={title} detail={detail} />}
			{trailing ? <div className="ms-auto flex shrink-0 items-center gap-2 text-muted-foreground">{trailing}</div> : null}
		</div>
	);
}

export function RowText({ title, detail }: { title: ReactNode; detail?: ReactNode }) {
	return (
		<div className="min-w-0 flex-1">
			<div className="truncate text-body text-foreground">{title}</div>
			{detail ? <div className="truncate text-callout text-muted-foreground">{detail}</div> : null}
		</div>
	);
}

/** A row that navigates: highlights on press and ends in a chevron, like a Settings row. */
export function RowLink({ leading, title, detail, trailing, className, ...link }: LinkProps & { leading?: ReactNode; title: ReactNode; detail?: ReactNode; trailing?: ReactNode; className?: string }) {
	return (
		<Link {...link} className={cn(rowBase, inset, leading ? "[--row-inset:3.25rem]" : null, "outline-none transition-colors duration-100 hover:bg-card-hover focus-visible:bg-card-hover focus-visible:outline-none active:bg-fill", className)}>
			{leading}
			<RowText title={title} detail={detail} />
			<div className="ms-auto flex shrink-0 items-center gap-1.5 text-muted-foreground">
				{trailing}
				<Icon icon={ArrowRight01Icon} size={14} strokeWidth={2} className="text-muted-foreground/60 rtl:-scale-x-100" />
			</div>
		</Link>
	);
}

/** A row that acts (button). Same look as RowLink without the chevron. */
export function RowButton({ leading, title, detail, trailing, className, onClick, disabled, tone }: { leading?: ReactNode; title: ReactNode; detail?: ReactNode; trailing?: ReactNode; className?: string; onClick: () => void; disabled?: boolean; tone?: "link" | "danger" }) {
	return (
		<button
			type="button"
			onClick={onClick}
			disabled={disabled}
			className={cn(rowBase, inset, leading ? "[--row-inset:3.25rem]" : null, "outline-none transition-colors duration-100 hover:bg-card-hover focus-visible:bg-card-hover active:bg-fill disabled:opacity-40", tone === "link" && "[&_.row-title]:text-link", tone === "danger" && "[&_.row-title]:text-danger", className)}
		>
			{leading}
			<div className="min-w-0 flex-1">
				<div className="row-title truncate text-body text-foreground">{title}</div>
				{detail ? <div className="truncate text-callout text-muted-foreground">{detail}</div> : null}
			</div>
			{trailing ? <div className="ms-auto flex shrink-0 items-center gap-2 text-muted-foreground">{trailing}</div> : null}
		</button>
	);
}
