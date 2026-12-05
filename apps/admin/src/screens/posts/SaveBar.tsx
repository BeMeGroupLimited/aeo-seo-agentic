/**
 * Unsaved changes float in one small bar at the bottom, where the toast lives, so the
 * way to keep or throw away edits is always in reach while scrolling a long draft.
 */
import { AnimatePresence, motion } from "motion/react";
import { Button } from "@/components/ui/button";
import { EXIT, SPRING_SMALL } from "@/lib/motion";

export function SaveBar({ show, onSave, onDiscard, saving, saveLabel = "Save" }: { show: boolean; onSave: () => void; onDiscard: () => void; saving: boolean; saveLabel?: string }) {
	return (
		<AnimatePresence initial={false}>
			{show ? (
				<motion.div
					role="region"
					aria-label="Unsaved changes"
					initial={{ opacity: 0, y: 16, scale: 0.98 }}
					animate={{ opacity: 1, y: 0, scale: 1, transition: SPRING_SMALL }}
					exit={{ opacity: 0, y: 8, transition: EXIT }}
					className="fixed inset-x-0 bottom-0 z-[65] flex justify-center px-4 pb-[max(1.25rem,env(safe-area-inset-bottom))] max-lg:pb-[calc(5.75rem+env(safe-area-inset-bottom))] lg:ps-[15rem]"
				>
					<div className="flex w-full max-w-md items-center gap-2 rounded-xl bg-elevated py-1.5 ps-4 pe-1.5 shadow-sheet">
						<p className="min-w-0 flex-1 truncate text-callout font-medium text-foreground">Unsaved changes</p>
						<Button size="sm" variant="secondary" onClick={onDiscard} disabled={saving}>
							Discard
						</Button>
						<Button size="sm" variant="primary" onClick={onSave} busy={saving}>
							{saveLabel}
						</Button>
					</div>
				</motion.div>
			) : null}
		</AnimatePresence>
	);
}
