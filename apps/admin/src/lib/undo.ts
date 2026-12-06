/**
 * Undo for actions the engine can't reverse (drop a held post, delete a
 * note). The change shows at once; the request waits until the undo toast
 * closes, so Undo simply cancels it. Leaving the page sends what is pending
 * (keepalive), so nothing is lost.
 *
 * The latest undo is also reachable from the keyboard (`u`) on screens that
 * bind it; Keywords keeps its own undo stack.
 */
import { notify } from "../components/ui/toast.tsx";

const UNDO_MS = 6000;

interface Pending {
	commit: (keepalive: boolean) => Promise<unknown>;
	timer: ReturnType<typeof setTimeout>;
}

const pending = new Map<string, Pending>();
let lastUndo: (() => void) | null = null;

function flush(keepalive: boolean) {
	for (const [key, p] of pending) {
		clearTimeout(p.timer);
		pending.delete(key);
		void p.commit(keepalive).catch(() => {});
	}
}

if (typeof window !== "undefined") {
	window.addEventListener("pagehide", () => flush(true));
}

/**
 * Show `label` with Undo, run `commit` when the toast closes unless undone.
 * `onUndo` restores the screen; `onError` runs when the late request fails.
 */
export function deferWithUndo(opts: { key: string; label: string; undoneLabel: string; commit: (keepalive: boolean) => Promise<unknown>; onUndo: () => void; onError?: (err: unknown) => void }) {
	const existing = pending.get(opts.key);
	if (existing) clearTimeout(existing.timer);
	const timer = setTimeout(() => {
		pending.delete(opts.key);
		if (lastUndo === undo) lastUndo = null;
		opts.commit(false).catch((err) => opts.onError?.(err));
	}, UNDO_MS);
	pending.set(opts.key, { commit: opts.commit, timer });
	const undo = () => {
		const p = pending.get(opts.key);
		if (!p) return;
		clearTimeout(p.timer);
		pending.delete(opts.key);
		if (lastUndo === undo) lastUndo = null;
		opts.onUndo();
		notify(opts.undoneLabel);
	};
	lastUndo = undo;
	notify(opts.label, { undo, timeout: UNDO_MS });
}

/** Register an undo for an action that can be reversed with another request. */
export function offerUndo(label: string, undo: () => void) {
	let used = false;
	const once = () => {
		if (used) return;
		used = true;
		if (lastUndo === once) lastUndo = null;
		undo();
	};
	lastUndo = once;
	notify(label, { undo: once });
	setTimeout(() => {
		if (lastUndo === once) lastUndo = null;
	}, UNDO_MS);
}

/** The `u` key. */
export function runLastUndo() {
	lastUndo?.();
}
