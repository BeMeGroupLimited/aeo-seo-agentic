/**
 * Modal dialogs on Base UI: a plain sheet for short forms (Add site, notes),
 * a confirmation for the few actions that can't be undone, and the keyboard
 * shortcuts list. All close with Esc and return focus to their trigger.
 */
import { Dialog } from "@base-ui/react/dialog";
import { useState, type ReactNode } from "react";
import { Icon } from "./Icon.tsx";

export function Modal({ open, onOpenChange, title, children, wide }: { open: boolean; onOpenChange: (o: boolean) => void; title: string; children: ReactNode; wide?: boolean }) {
	return (
		<Dialog.Root open={open} onOpenChange={onOpenChange}>
			<Dialog.Portal>
				<Dialog.Backdrop className="backdrop" />
				<Dialog.Popup className="dialog" data-wide={wide ? "" : undefined}>
					<div className="dialog-head">
						<Dialog.Title className="dialog-title">{title}</Dialog.Title>
						<Dialog.Close className="icon-btn" aria-label="Close">
							<Icon name="cross" />
						</Dialog.Close>
					</div>
					{children}
				</Dialog.Popup>
			</Dialog.Portal>
		</Dialog.Root>
	);
}

/**
 * Confirm an irreversible action. The title names the action and the object;
 * the body says what happens; the button repeats the verb.
 */
export function ConfirmDialog({
	open,
	onOpenChange,
	title,
	body,
	confirmLabel,
	onConfirm,
}: {
	open: boolean;
	onOpenChange: (o: boolean) => void;
	title: string;
	body: ReactNode;
	confirmLabel: string;
	onConfirm: () => Promise<void> | void;
}) {
	const [busy, setBusy] = useState(false);
	return (
		<Dialog.Root open={open} onOpenChange={(o) => !busy && onOpenChange(o)}>
			<Dialog.Portal>
				<Dialog.Backdrop className="backdrop" />
				<Dialog.Popup className="dialog" role="alertdialog">
					<Dialog.Title className="dialog-title confirm-title">{title}</Dialog.Title>
					<Dialog.Description className="confirm-body">{body}</Dialog.Description>
					<div className="dialog-actions">
						<Dialog.Close className="btn btn-secondary" disabled={busy}>
							Cancel
						</Dialog.Close>
						<button
							className="btn btn-danger"
							type="button"
							disabled={busy}
							onClick={async () => {
								setBusy(true);
								try {
									await onConfirm();
								} finally {
									setBusy(false);
								}
								onOpenChange(false);
							}}
						>
							{confirmLabel}
						</button>
					</div>
				</Dialog.Popup>
			</Dialog.Portal>
		</Dialog.Root>
	);
}

export function ShortcutsDialog({ open, onOpenChange, shortcuts }: { open: boolean; onOpenChange: (o: boolean) => void; shortcuts: [string[], string][] }) {
	return (
		<Modal open={open} onOpenChange={onOpenChange} title="Keyboard shortcuts">
			<dl className="shortcuts">
				{shortcuts.map(([ks, what]) => (
					<div key={what} className="shortcut">
						<dt>{what}</dt>
						<dd>
							{ks.map((key) => (
								<kbd key={key} className="kbd">
									{key}
								</kbd>
							))}
						</dd>
					</div>
				))}
			</dl>
		</Modal>
	);
}

/** The `?` button in a page header that opens the shortcuts list (hidden on touch). */
export function ShortcutsButton({ onClick }: { onClick: () => void }) {
	return (
		<button className="icon-btn kw-shortcuts-btn" data-size="regular" type="button" aria-label="Keyboard shortcuts" onClick={onClick}>
			<span className="kbd-glyph" aria-hidden="true">
				?
			</span>
		</button>
	);
}
