/**
 * Toasts: one dark capsule at the bottom centre, like the HUDs iOS shows after an
 * action. It confirms what happened and, for reversible actions, offers Undo.
 * One at a time: a new toast replaces the last. Announced politely to screen readers.
 */
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useEffect, useSyncExternalStore } from "react";
import { EXIT, SPRING_SMALL } from "@/lib/motion";

interface Toast {
	id: number;
	label: string;
	undo?: () => void;
	timeout: number;
}

let current: Toast | null = null;
let seq = 0;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

export function notify(label: string, opts: { undo?: () => void; timeout?: number } = {}) {
	current = { id: ++seq, label, undo: opts.undo, timeout: opts.timeout ?? (opts.undo ? 6000 : 4000) };
	emit();
}

function dismiss(id: number) {
	if (current?.id === id) {
		current = null;
		emit();
	}
}

export function Toaster() {
	const toast = useSyncExternalStore(
		(cb) => {
			listeners.add(cb);
			return () => listeners.delete(cb);
		},
		() => current,
		() => null,
	);
	const reduce = useReducedMotion();
	useEffect(() => {
		if (!toast) return;
		const t = setTimeout(() => dismiss(toast.id), toast.timeout);
		return () => clearTimeout(t);
	}, [toast]);

	return (
		<div aria-live="polite" role="status" className="pointer-events-none fixed inset-x-0 bottom-0 z-[70] flex justify-center px-4 pb-[max(1.25rem,env(safe-area-inset-bottom))] max-lg:pb-[calc(5.5rem+env(safe-area-inset-bottom))]">
			<AnimatePresence mode="popLayout" initial={false}>
				{toast ? (
					<motion.div
						key={toast.id}
						initial={{ opacity: 0, y: reduce ? 0 : 16, scale: reduce ? 1 : 0.96 }}
						animate={{ opacity: 1, y: 0, scale: 1, transition: SPRING_SMALL }}
						exit={{ opacity: 0, y: reduce ? 0 : 8, transition: EXIT }}
						className="pointer-events-auto flex min-h-10 max-w-[min(34rem,100%)] items-center gap-3 rounded-xl bg-[#18181b] py-1.5 ps-4 pe-1.5 text-callout font-medium text-white shadow-toast dark:bg-[#2c2c30] dark:ring-1 dark:ring-white/10"
					>
						<span className="py-1">{toast.label}</span>
						{toast.undo ? (
							<button
								type="button"
								onClick={() => {
									toast.undo?.();
									dismiss(toast.id);
								}}
								className="h-7 shrink-0 rounded-lg bg-white/14 px-2.5 text-callout font-semibold text-white transition-[background-color,scale] duration-150 hover:bg-white/24 active:scale-[0.96] pointer-coarse:h-10"
							>
								Undo
							</button>
						) : (
							<span className="pe-2.5" />
						)}
					</motion.div>
				) : null}
			</AnimatePresence>
		</div>
	);
}
