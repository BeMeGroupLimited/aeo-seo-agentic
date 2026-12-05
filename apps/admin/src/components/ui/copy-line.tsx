/** A command or snippet to copy, with a copy button whose icon swaps to a tick. */
import { Copy01Icon, Tick02Icon } from "@hugeicons/core-free-icons";
import { AnimatePresence, motion } from "motion/react";
import { useState } from "react";
import { SPRING_SMALL } from "@/lib/motion";
import { Icon } from "./icon.tsx";

export function CopyLine({ text, label = "Copy" }: { text: string; label?: string }) {
	const [copied, setCopied] = useState(false);
	return (
		<div className="flex min-w-0 items-center gap-2 rounded-field border border-border bg-fill py-1 ps-3 pe-1">
			<code className="min-w-0 flex-1 overflow-x-auto whitespace-pre font-mono text-footnote text-foreground [scrollbar-width:none]">{text}</code>
			<button
				type="button"
				aria-label={copied ? "Copied" : label}
				title={label}
				onClick={async () => {
					await navigator.clipboard.writeText(text);
					setCopied(true);
					setTimeout(() => setCopied(false), 1600);
				}}
				className="relative inline-flex size-7 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-[background-color,scale] duration-150 hover:bg-fill-hover hover:text-foreground active:scale-[0.96] pointer-coarse:size-11"
			>
				<AnimatePresence initial={false} mode="popLayout">
					<motion.span key={copied ? "y" : "n"} initial={{ opacity: 0, scale: 0.25, filter: "blur(4px)" }} animate={{ opacity: 1, scale: 1, filter: "blur(0px)" }} exit={{ opacity: 0, scale: 0.25, filter: "blur(4px)" }} transition={SPRING_SMALL} className="inline-flex">
						<Icon icon={copied ? Tick02Icon : Copy01Icon} size={15} className={copied ? "text-success" : undefined} />
					</motion.span>
				</AnimatePresence>
			</button>
		</div>
	);
}
