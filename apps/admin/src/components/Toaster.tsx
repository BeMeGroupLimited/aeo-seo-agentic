/**
 * One toast at a time, bottom right (bottom on phones), ink surface. Undo is
 * the toast's action; `u` triggers the same undo from the keyboard.
 */
import { Toast } from "@base-ui/react/toast";
import type { ReactNode } from "react";

export const toastManager = Toast.createToastManager();

export interface NotifyOptions {
	undo?: () => void;
	/** Milliseconds; undo toasts stay 6 s. */
	timeout?: number;
}

export function notify(title: string, opts: NotifyOptions = {}) {
	return toastManager.add({
		title,
		timeout: opts.timeout ?? (opts.undo ? 6000 : 4000),
		priority: "low",
		actionProps: opts.undo
			? {
					children: (
						<>
							Undo <kbd className="kbd">U</kbd>
						</>
					),
					onClick: opts.undo,
				}
			: undefined,
	});
}

function ToastList() {
	const { toasts } = Toast.useToastManager();
	return toasts.map((t) => (
		<Toast.Root key={t.id} toast={t} className="toast" swipeDirection={["down", "right"]}>
			<Toast.Title className="toast-title" />
			<Toast.Action className="toast-action" />
		</Toast.Root>
	));
}

export function Toaster({ children }: { children: ReactNode }) {
	return (
		<Toast.Provider toastManager={toastManager} limit={1}>
			{children}
			<Toast.Portal>
				<Toast.Viewport className="toast-viewport">
					<ToastList />
				</Toast.Viewport>
			</Toast.Portal>
		</Toast.Provider>
	);
}
