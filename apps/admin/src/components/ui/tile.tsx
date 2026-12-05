/**
 * A small tinted glyph, the way macOS Mail and Reminders mark lists: the glyph in a system
 * colour on a faint wash of it. Used sparingly, where colour tells places or kinds apart.
 */
import type { CSSProperties } from "react";
import { cn } from "@/lib/utils";
import { Icon, type IconSvgElement } from "./icon.tsx";

export type Tint = "blue" | "orange" | "pink" | "indigo" | "green" | "gray" | "teal";

export function Tile({ icon, tint, size = "sm", className }: { icon: IconSvgElement; tint: Tint; size?: "sm" | "md" | "lg"; className?: string }) {
	const box = size === "lg" ? "size-10 rounded-[10px]" : size === "md" ? "size-8 rounded-lg" : "size-6 rounded-md";
	const glyph = size === "lg" ? 20 : size === "md" ? 17 : 14;
	const style = { color: `var(--tint-${tint})`, background: `color-mix(in srgb, var(--tint-${tint}) 13%, transparent)` } as CSSProperties;
	return (
		<span aria-hidden="true" style={style} className={cn("inline-flex shrink-0 items-center justify-center", box, className)}>
			<Icon icon={icon} size={glyph} strokeWidth={1.9} />
		</span>
	);
}
