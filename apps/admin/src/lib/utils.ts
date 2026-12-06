// Vendored from beUI (beui.dev, MIT), adapted for this admin: tailwind-merge learns the
// design system's own scale names, so `text-figure` and `text-foreground` (size and
// colour) both survive a merge instead of one replacing the other.
import { clsx, type ClassValue } from "clsx";
import { extendTailwindMerge } from "tailwind-merge";

const twMerge = extendTailwindMerge({
	extend: {
		theme: {
			text: ["large-title", "title", "headline", "body", "callout", "footnote", "caption", "figure"],
			radius: ["field", "group", "popover", "sheet", "tile"],
			shadow: ["thumb", "popover", "sheet", "toast"],
		},
	},
});

export function cn(...inputs: ClassValue[]) {
	return twMerge(clsx(inputs));
}
