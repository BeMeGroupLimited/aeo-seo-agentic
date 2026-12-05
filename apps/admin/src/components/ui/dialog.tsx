/**
 * Confirmation for the few actions that can't be undone. The title names the action and
 * the object; the buttons say what they do. Grows in from 0.98 and dims the page behind,
 * because it blocks the task until answered.
 */
import { Dialog as D } from "@base-ui/react/dialog";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { Button } from "./button.tsx";

export function ConfirmDialog({
	open,
	onOpenChange,
	title,
	children,
	confirmLabel,
	cancelLabel = "Cancel",
	onConfirm,
	busy,
	tone = "danger",
}: {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	title: ReactNode;
	children?: ReactNode;
	confirmLabel: string;
	cancelLabel?: string;
	onConfirm: () => void;
	busy?: boolean;
	tone?: "danger" | "primary";
}) {
	return (
		<D.Root open={open} onOpenChange={onOpenChange}>
			<D.Portal>
				<D.Backdrop className="fixed inset-0 z-[80] bg-scrim transition-opacity duration-200 data-[ending-style]:opacity-0 data-[starting-style]:opacity-0" />
				<D.Popup className="fixed left-1/2 top-1/2 z-[81] w-[min(calc(100vw-2rem),26rem)] -translate-x-1/2 -translate-y-1/2 rounded-sheet bg-elevated p-5 shadow-sheet outline-none transition-[opacity,scale] duration-200 ease-out data-[ending-style]:scale-[0.99] data-[ending-style]:opacity-0 data-[starting-style]:scale-[0.98] data-[starting-style]:opacity-0">
					<D.Title className="text-title text-foreground">{title}</D.Title>
					{children ? <D.Description render={<div />} className="mt-2 text-callout text-muted-foreground">{children}</D.Description> : null}
					<div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
						<D.Close render={<Button variant="secondary">{cancelLabel}</Button>} />
						<Button variant="primary" className={cn(tone === "danger" && "bg-danger hover:bg-danger/90 active:bg-danger")} onClick={onConfirm} busy={busy}>
							{confirmLabel}
						</Button>
					</div>
				</D.Popup>
			</D.Portal>
		</D.Root>
	);
}
