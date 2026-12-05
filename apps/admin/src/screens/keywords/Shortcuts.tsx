/** The keyboard shortcuts sheet (`?`). Lists exactly what the screen binds. */
import { Dialog } from "@base-ui/react/dialog";
import { Cancel01Icon } from "@hugeicons/core-free-icons";
import { IconButton } from "@/components/ui/button";
import { Kbd } from "@/components/ui/kbd";

const SHORTCUTS: [string[], string][] = [
	[["J", "K"], "Next and previous keyword"],
	[["Enter"], "Open details"],
	[["A"], "Approve"],
	[["R"], "Reject"],
	[["E"], "Edit the question"],
	[["X"], "Select"],
	[["U"], "Undo"],
	[["Esc"], "Close details, or clear the selection"],
	[["?"], "Show shortcuts"],
];

export function ShortcutsDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
	return (
		<Dialog.Root open={open} onOpenChange={onOpenChange}>
			<Dialog.Portal>
				<Dialog.Backdrop className="fixed inset-0 z-[80] bg-scrim transition-opacity duration-200 data-[ending-style]:opacity-0 data-[starting-style]:opacity-0" />
				<Dialog.Popup className="fixed left-1/2 top-1/2 z-[81] w-[min(calc(100vw-2rem),26rem)] -translate-x-1/2 -translate-y-1/2 rounded-sheet bg-elevated p-2 shadow-sheet outline-none transition-[opacity,scale] duration-200 ease-out data-[ending-style]:scale-[0.99] data-[ending-style]:opacity-0 data-[starting-style]:scale-[0.98] data-[starting-style]:opacity-0">
					<div className="flex items-center gap-3 px-4 pb-2 pt-3">
						<Dialog.Title className="min-w-0 flex-1 text-headline text-foreground">Keyboard shortcuts</Dialog.Title>
						<Dialog.Close render={<IconButton icon={Cancel01Icon} label="Close" tone="filled" />} />
					</div>
					<dl className="px-2 pb-2">
						{SHORTCUTS.map(([ks, what]) => (
							<div key={what} className="flex min-h-10 items-center justify-between gap-4 rounded-[10px] px-2 text-body">
								<dt className="text-foreground">{what}</dt>
								<dd className="flex shrink-0 gap-1">
									{ks.map((k) => (
										<Kbd key={k}>{k}</Kbd>
									))}
								</dd>
							</div>
						))}
					</dl>
				</Dialog.Popup>
			</Dialog.Portal>
		</Dialog.Root>
	);
}
