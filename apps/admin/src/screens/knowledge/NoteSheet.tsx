/**
 * Add or edit an operator note in a sheet. The list stays in view behind it, so the
 * operator can see what they're correcting. ⌘↩ saves.
 */
import type { KnowledgeChunk, Site } from "@aeo/contracts";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { TextArea, TextField } from "@/components/ui/field";
import { Inspector } from "@/components/ui/inspector";
import { notify } from "@/components/ui/toast";
import { api } from "@/lib/api";

const MAX = 4000;

export function NoteSheet({ site, state, onClose, onSaved }: { site: Site; state: { chunk: KnowledgeChunk | null } | null; onClose: () => void; onSaved: (c: KnowledgeChunk, created: boolean) => void }) {
	const editing = state?.chunk ?? null;
	const [title, setTitle] = useState("");
	const [text, setText] = useState("");
	const [error, setError] = useState<string | null>(null);
	const [busy, setBusy] = useState(false);
	const textRef = useRef<HTMLTextAreaElement>(null);
	const formId = useId();

	useEffect(() => {
		if (!state) return;
		setTitle(typeof state.chunk?.meta.title === "string" ? state.chunk.meta.title : "");
		setText(state.chunk?.text ?? "");
		setError(null);
	}, [state]);

	const submit = async (e?: FormEvent) => {
		e?.preventDefault();
		if (!text.trim()) {
			setError("Write the note first.");
			textRef.current?.focus();
			return;
		}
		setBusy(true);
		try {
			const body = { text: text.trim(), ...(title.trim() ? { title: title.trim() } : {}) };
			const res = editing ? await api.editNote(site.id, editing.id, body) : await api.addNote(site.id, body);
			onSaved(res.chunk, !editing);
			notify(editing ? "Note saved" : "Note added. Writers use it from the next post.");
			onClose();
		} catch {
			setError("Couldn't save the note. Check your connection and try again.");
		} finally {
			setBusy(false);
		}
	};

	return (
		<Inspector
			open={state !== null}
			onOpenChange={(o) => !o && onClose()}
			title={editing ? "Edit note" : "Add note"}
			footer={
				<div className="flex items-center justify-end gap-2">
					<Button onClick={onClose}>Cancel</Button>
					<Button variant="primary" type="submit" form={formId} busy={busy}>
						{editing ? "Save note" : "Add note"}
					</Button>
				</div>
			}
		>
			<form id={formId} onSubmit={submit} noValidate className="flex flex-col gap-5 pt-1">
				<p className="text-callout text-muted-foreground">Notes are the highest-trust knowledge. Writers treat them as fact, ahead of the code and the website.</p>
				<TextField label="Title" hint="Optional" value={title} maxLength={200} onChange={(e) => setTitle(e.target.value)} placeholder="Refund policy" />
				<div>
					<TextArea
						ref={textRef}
						label="Note"
						rows={9}
						maxLength={MAX}
						value={text}
						error={error ?? undefined}
						autoFocus={typeof window !== "undefined" && !("ontouchstart" in window)}
						placeholder="Refunds are available within 14 days of purchase."
						onChange={(e) => {
							setText(e.target.value);
							setError(null);
						}}
						onKeyDown={(e) => {
							if ((e.metaKey || e.ctrlKey) && e.key === "Enter") void submit();
						}}
					/>
					<p className="mt-1.5 px-1 text-end text-caption text-muted-foreground tabular" aria-hidden="true">
						{text.length.toLocaleString()} / {MAX.toLocaleString()}
					</p>
				</div>
			</form>
		</Inspector>
	);
}
