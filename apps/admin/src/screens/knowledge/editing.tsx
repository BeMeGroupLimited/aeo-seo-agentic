/**
 * Editing pieces for the brand pack, built to read like a document rather than a form:
 * borderless text that grows with its content, list items that look like list items, and
 * tokens for single words. Every field is still a real labelled control.
 */
import { Add01Icon, Cancel01Icon } from "@hugeicons/core-free-icons";
import { useLayoutEffect, useRef, type KeyboardEvent, type ReactNode, type TextareaHTMLAttributes } from "react";
import { Icon } from "@/components/ui/icon";
import { cn } from "@/lib/utils";

export type FieldErrors = Record<string, string>;

/** Zod issues to "path.to.field" → sentence. */
export function issuesToErrors(issues: readonly { path: readonly PropertyKey[]; message: string }[]): FieldErrors {
	const out: FieldErrors = {};
	for (const i of issues) {
		const key = i.path.map(String).join(".");
		const t = i.message.charAt(0).toUpperCase() + i.message.slice(1);
		if (!out[key]) out[key] = /[.!?]$/.test(t) ? t : `${t}.`;
	}
	return out;
}

/** A textarea that grows to fit what's in it, so long text never scrolls inside a box. */
export function GrowingText({ className, value, ...props }: TextareaHTMLAttributes<HTMLTextAreaElement> & { value: string }) {
	const ref = useRef<HTMLTextAreaElement>(null);
	useLayoutEffect(() => {
		const el = ref.current;
		if (!el) return;
		el.style.height = "auto";
		el.style.height = `${el.scrollHeight}px`;
	}, [value]);
	useLayoutEffect(() => {
		const el = ref.current;
		if (!el) return;
		const ro = new ResizeObserver(() => {
			el.style.height = "auto";
			el.style.height = `${el.scrollHeight}px`;
		});
		ro.observe(el.parentElement ?? el);
		return () => ro.disconnect();
	}, []);
	return (
		<textarea
			ref={ref}
			rows={1}
			value={value}
			className={cn("block w-full resize-none overflow-hidden bg-transparent text-foreground outline-none placeholder:text-muted-foreground", className)}
			{...props}
		/>
	);
}

/** Removes a row. Quiet until the row is hovered or focused; always shown on touch. */
export function RemoveButton({ label, onClick }: { label: string; onClick: () => void }) {
	return (
		<button
			type="button"
			aria-label={label}
			title={label}
			onClick={onClick}
			className="inline-flex size-6 shrink-0 items-center justify-center rounded-md text-muted-foreground opacity-0 outline-none transition-[opacity,background-color,color] duration-150 hover:bg-danger-fill hover:text-danger focus-visible:opacity-100 group-hover/row:opacity-100 group-focus-within/row:opacity-100 pointer-coarse:size-10 pointer-coarse:opacity-100"
		>
			<Icon icon={Cancel01Icon} size={15} strokeWidth={2} />
		</button>
	);
}

/** "Add a …" at the foot of a list, in link blue like a Settings row action. */
export function AddRow({ label, onClick }: { label: string; onClick: () => void }) {
	return (
		<button
			type="button"
			onClick={onClick}
			className="relative flex min-h-10 w-full items-center gap-2.5 px-3.5 text-start text-callout text-link outline-none transition-colors duration-100 before:absolute before:end-0 before:start-3.5 before:top-0 before:h-px before:bg-separator first:before:hidden hover:bg-card-hover focus-visible:bg-card-hover active:bg-fill pointer-coarse:min-h-14"
		>
			<span className="inline-flex size-4 items-center justify-center rounded-full bg-link text-white">
				<Icon icon={Add01Icon} size={13} strokeWidth={2.5} />
			</span>
			{label}
		</button>
	);
}

/** Focus the last field in a container once the new row renders. */
export function focusLast(container: HTMLElement | null) {
	requestAnimationFrame(() => {
		const fields = container?.querySelectorAll<HTMLElement>("textarea, input");
		fields?.[fields.length - 1]?.focus();
	});
}

/** Enter in a single-line list item adds the next item, as in Notes and Reminders. */
export function enterAdds(onAdd: () => void) {
	return (e: KeyboardEvent<HTMLTextAreaElement | HTMLInputElement>) => {
		if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
			e.preventDefault();
			onAdd();
		}
	};
}

/**
 * An editable list inside a grouped surface: bullets or numbers at the start, the text,
 * then remove. Errors sit under the item they belong to.
 */
export function ListEditor({
	label,
	items,
	onChange,
	errors,
	path,
	addLabel,
	marker = "bullet",
	placeholder,
	itemClassName,
}: {
	label: string;
	items: string[];
	onChange: (v: string[]) => void;
	errors: FieldErrors;
	path: string;
	addLabel: string;
	marker?: "bullet" | "number" | "none";
	placeholder?: string;
	itemClassName?: string;
}) {
	const listRef = useRef<HTMLUListElement>(null);
	const add = () => {
		onChange([...items, ""]);
		focusLast(listRef.current);
	};
	return (
		<div role="group" aria-label={label}>
			<ul ref={listRef}>
				{items.map((item, i) => {
					const err = errors[`${path}.${i}`];
					return (
						<li key={i} className="group/row relative flex items-start gap-3 px-3.5 py-2 before:absolute before:end-0 before:start-3.5 before:top-0 before:h-px before:bg-separator first:before:hidden">
							{marker === "bullet" ? <span aria-hidden="true" className="mt-[0.55rem] size-1 shrink-0 rounded-full bg-muted-foreground/70" /> : marker === "number" ? <span aria-hidden="true" className="mt-[0.1rem] w-5 shrink-0 text-end text-body text-muted-foreground tabular">{i + 1}</span> : null}
							<div className="min-w-0 flex-1">
								<GrowingText
									value={item}
									aria-label={`${label} ${i + 1}`}
									aria-invalid={err ? true : undefined}
									placeholder={placeholder}
									onChange={(e) => onChange(items.map((x, j) => (j === i ? e.target.value : x)))}
									onKeyDown={enterAdds(add)}
									className={cn("text-body leading-[1.5]", itemClassName)}
								/>
								{err ? <p className="mt-1 text-footnote text-danger">{err}</p> : null}
							</div>
							<RemoveButton label={`Remove ${label.toLowerCase()} ${i + 1}`} onClick={() => onChange(items.filter((_, j) => j !== i))} />
						</li>
					);
				})}
			</ul>
			<AddRow label={addLabel} onClick={add} />
		</div>
	);
}

/** Single words (tone) as tokens, with a field at the end that turns Enter or a comma into a new token. */
export function TokenEditor({ label, items, onChange, errors, path, placeholder }: { label: string; items: string[]; onChange: (v: string[]) => void; errors: FieldErrors; path: string; placeholder: string }) {
	const inputRef = useRef<HTMLInputElement>(null);
	const commit = () => {
		const el = inputRef.current;
		if (!el) return;
		const words = el.value
			.split(",")
			.map((w) => w.trim())
			.filter((w) => w && !items.includes(w));
		if (words.length) onChange([...items, ...words]);
		el.value = "";
	};
	const errorList = items.map((_, i) => errors[`${path}.${i}`]).filter(Boolean);
	return (
		<div role="group" aria-label={label} className="px-3.5 py-2.5">
			<ul className="flex flex-wrap items-center gap-1.5">
				{items.map((w, i) => (
					<li key={`${w}-${i}`} className="inline-flex h-6 items-center gap-0.5 rounded-md border border-border bg-fill ps-2 pe-0.5 text-callout text-foreground">
						{w}
						<button
							type="button"
							aria-label={`Remove ${w}`}
							onClick={() => onChange(items.filter((_, j) => j !== i))}
							className="inline-flex size-5 items-center justify-center rounded text-muted-foreground outline-none transition-colors hover:bg-fill-hover hover:text-foreground pointer-coarse:size-8"
						>
							<Icon icon={Cancel01Icon} size={12} strokeWidth={2.5} />
						</button>
					</li>
				))}
				<li className="min-w-[10rem] flex-1">
					<input
						ref={inputRef}
						aria-label={`Add ${label.toLowerCase()}`}
						placeholder={placeholder}
						onKeyDown={(e) => {
							if ((e.key === "Enter" || e.key === ",") && !e.nativeEvent.isComposing) {
								e.preventDefault();
								commit();
							} else if (e.key === "Backspace" && !e.currentTarget.value && items.length) onChange(items.slice(0, -1));
						}}
						onBlur={commit}
						className="h-6 w-full bg-transparent px-1 text-callout text-foreground outline-none placeholder:text-muted-foreground"
					/>
				</li>
			</ul>
			{errorList.length ? <p className="mt-2 text-footnote text-danger">{errorList[0]}</p> : null}
		</div>
	);
}

/** A section heading with an optional count, anchored for the contents list. */
export function SectionTitle({ id, children, count }: { id: string; children: ReactNode; count?: number }) {
	return (
		<span id={id} className="flex items-baseline gap-2">
			{children}
			{count !== undefined ? <span className="text-callout font-normal text-muted-foreground tabular">{count}</span> : null}
		</span>
	);
}
