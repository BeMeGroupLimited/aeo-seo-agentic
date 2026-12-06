/** The keyboard shortcuts sheet (the `?` key), and the toolbar button that opens it. */
import { Dialog as D } from "@base-ui/react/dialog";
import { Cancel01Icon } from "@hugeicons/core-free-icons";
import { Fragment } from "react";
import { Button, IconButton } from "@/components/ui/button";
import { Kbd } from "@/components/ui/kbd";

export type Shortcut = [keys: string[], what: string];

export function ShortcutsButton({ onClick }: { onClick: () => void }) {
	return (
		<Button size="sm" variant="plain" onClick={onClick} className="max-lg:hidden" aria-label="Keyboard shortcuts">
			Shortcuts
		</Button>
	);
}

export function ShortcutsDialog({ open, onOpenChange, shortcuts }: { open: boolean; onOpenChange: (open: boolean) => void; shortcuts: Shortcut[] }) {
	return (
		<D.Root open={open} onOpenChange={onOpenChange}>
			<D.Portal>
				<D.Backdrop className="fixed inset-0 z-[80] bg-scrim transition-opacity duration-200 data-[ending-style]:opacity-0 data-[starting-style]:opacity-0" />
				<D.Popup className="fixed left-1/2 top-1/2 z-[81] w-[min(calc(100vw-2rem),24rem)] -translate-x-1/2 -translate-y-1/2 rounded-sheet bg-elevated p-6 shadow-sheet outline-none transition-[opacity,scale] duration-200 ease-out data-[ending-style]:scale-[0.99] data-[ending-style]:opacity-0 data-[starting-style]:scale-[0.98] data-[starting-style]:opacity-0">
					<div className="flex items-center justify-between gap-3">
						<D.Title className="text-body font-semibold text-foreground">Keyboard shortcuts</D.Title>
						<D.Close render={<IconButton icon={Cancel01Icon} label="Close" />} />
					</div>
					<dl className="mt-4 grid grid-cols-[auto_1fr] items-center gap-x-4 gap-y-3">
						{shortcuts.map(([ks, what]) => (
							<Fragment key={what}>
								<dt className="flex gap-1">
									{ks.map((k) => (
										<Kbd key={k}>{k}</Kbd>
									))}
								</dt>
								<dd className="text-callout text-foreground">{what}</dd>
							</Fragment>
						))}
					</dl>
				</D.Popup>
			</D.Portal>
		</D.Root>
	);
}
