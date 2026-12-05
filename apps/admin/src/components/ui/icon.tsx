import { HugeiconsIcon, type IconSvgElement } from "@hugeicons/react";

/**
 * Hugeicons at the weight of the text beside them (better-ui: 1.5 stroke at 400,
 * heavier as text gets bolder). Always decorative: the control carries the name.
 */
export function Icon({ icon, size = 18, strokeWidth = 1.75, className }: { icon: IconSvgElement; size?: number; strokeWidth?: number; className?: string }) {
	return <HugeiconsIcon icon={icon} size={size} strokeWidth={strokeWidth} className={className} aria-hidden="true" focusable="false" />;
}

export type { IconSvgElement };
