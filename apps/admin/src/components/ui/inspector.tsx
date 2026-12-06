/**
 * A modal detail surface: a sheet from the right on desktop, a bottom sheet on phones
 * (beUI Drawer and BottomSheet: focus trap, Escape, swipe to dismiss, focus returns to
 * the opener). For a panel that must not block the list behind it, lay it out inline.
 */
import type { ReactNode } from "react";
import { Cancel01Icon } from "@hugeicons/core-free-icons";
import { BottomSheet } from "@/components/motion/bottom-sheet";
import { Drawer } from "@/components/motion/drawer";
import { DESKTOP, useMedia } from "@/lib/use-media";
import { IconButton } from "./button.tsx";

export function Inspector({ open, onOpenChange, title, children, footer }: { open: boolean; onOpenChange: (open: boolean) => void; title: string; children: ReactNode; footer?: ReactNode }) {
	const desktop = useMedia(DESKTOP);
	if (!desktop)
		return (
			<BottomSheet open={open} onOpenChange={onOpenChange} title={title} snapPoints={[0.92]}>
				<div className="pt-2">{children}</div>
				{footer ? <div className="sticky bottom-0 -mx-4 mt-4 bg-background px-4 pb-2 pt-3">{footer}</div> : null}
			</BottomSheet>
		);
	return (
		<Drawer open={open} onOpenChange={onOpenChange} side="right" ariaLabel={title} className="w-[26rem] max-w-[92vw]">
			<div className="flex h-14 items-center gap-3 border-b border-border px-5">
				<h2 className="min-w-0 flex-1 text-body font-semibold text-foreground">{title}</h2>
				<IconButton icon={Cancel01Icon} label="Close" onClick={() => onOpenChange(false)} />
			</div>
			<div className="flex-1 overflow-y-auto overscroll-contain px-5 py-5">{children}</div>
			{footer ? <div className="border-t border-separator px-5 py-4">{footer}</div> : null}
		</Drawer>
	);
}
