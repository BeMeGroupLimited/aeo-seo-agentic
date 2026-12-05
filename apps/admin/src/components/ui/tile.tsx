/**
 * A row's leading glyph on a neutral square. Colour is kept for meaning (owner, 2026-12-06):
 * the square only takes a colour through `tone`, for a state worth noticing (failed, held,
 * live). The `tint` each kind of thing has is kept for callers but no longer painted.
 */
import { cn } from "@/lib/utils";
import { Icon, type IconSvgElement } from "./icon.tsx";

export type Tint = "blue" | "orange" | "pink" | "indigo" | "green" | "gray" | "teal";
export type TileTone = "danger" | "warning" | "success";

const tones: Record<TileTone, string> = {
	danger: "bg-danger-fill text-danger",
	warning: "bg-warning-fill text-warning",
	success: "bg-success-fill text-success",
};

export function Tile({ icon, tone, size = "sm", className }: { icon: IconSvgElement; tint?: Tint; tone?: TileTone; size?: "sm" | "md" | "lg"; className?: string }) {
	const box = size === "lg" ? "size-10 rounded-[10px]" : size === "md" ? "size-8 rounded-lg" : "size-6 rounded-md";
	const glyph = size === "lg" ? 20 : size === "md" ? 17 : 14;
	return (
		<span aria-hidden="true" className={cn("inline-flex shrink-0 items-center justify-center", tone ? tones[tone] : "bg-fill text-muted-foreground", box, className)}>
			<Icon icon={icon} size={glyph} strokeWidth={1.75} />
		</span>
	);
}
