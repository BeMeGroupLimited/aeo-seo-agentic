/**
 * Settings form parts, laid out like macOS System Settings: inset grouped surfaces whose
 * rows put the label on the leading side and the control on the trailing side (stacked on
 * phones). Errors sit under their control, say how to fix it, and are tied to it with
 * aria-describedby.
 */
import { Add01Icon, Alert02Icon, Cancel01Icon } from "@hugeicons/core-free-icons";
import { useId, useRef, type InputHTMLAttributes, type ReactNode } from "react";
import { fieldClass } from "@/components/ui/field";
import { Icon } from "@/components/ui/icon";
import { Switch } from "@/components/motion/switch";
import { cn } from "@/lib/utils";

export type FieldErrors = Record<string, string>;

const sentence = (s: string) => {
	const t = s.charAt(0).toUpperCase() + s.slice(1);
	return /[.!?]$/.test(t) ? t : `${t}.`;
};

/** Zod or engine issues → messages keyed by dotted path ("theme.colours.text"). */
export function issuesToErrors(issues: readonly { path: readonly PropertyKey[]; message: string }[]): FieldErrors {
	const out: FieldErrors = {};
	for (const i of issues) {
		const key = i.path.map(String).join(".");
		if (!out[key]) out[key] = sentence(i.message);
	}
	return out;
}

/** Issues from a 400 response's details, when they have that shape. */
export function detailsToErrors(details: unknown): FieldErrors | null {
	if (!Array.isArray(details)) return null;
	const issues = details.filter((d): d is { path: PropertyKey[]; message: string } => Boolean(d && typeof d === "object" && Array.isArray((d as { path?: unknown }).path) && typeof (d as { message?: unknown }).message === "string"));
	return issues.length ? issuesToErrors(issues) : null;
}

export { sentence };

/** A titled inset group of form rows. */
export function FormGroup({ title, id, action, footer, children }: { title?: string; id?: string; action?: ReactNode; footer?: ReactNode; children: ReactNode }) {
	return (
		<section aria-labelledby={title ? id : undefined} className="min-w-0">
			{title || action ? (
				<div className="mb-2 flex min-h-6 items-end justify-between gap-3 px-0.5">
					{title ? (
						<h2 id={id} className="text-callout font-semibold text-foreground">
							{title}
						</h2>
					) : (
						<span />
					)}
					{action}
				</div>
			) : null}
			<div className="surface">{children}</div>
			{footer ? <div className="mt-2 px-0.5 text-footnote text-muted-foreground">{footer}</div> : null}
		</section>
	);
}

const rowLine = "relative before:pointer-events-none before:absolute before:end-0 before:start-3.5 before:top-0 before:h-px before:bg-separator first:before:hidden";

export function FieldError({ id, children }: { id: string; children: ReactNode }) {
	return (
		<p id={id} className="mt-1.5 flex items-start gap-1.5 text-footnote text-danger">
			<Icon icon={Alert02Icon} size={15} strokeWidth={2} className="mt-px shrink-0" />
			<span>{children}</span>
		</p>
	);
}

/**
 * One row: label leading, control trailing. `children` gets the ids that tie the control
 * to its label, hint and error.
 */
export function FieldRow({
	label,
	hint,
	error,
	children,
	group,
	align = "center",
}: {
	label: string;
	hint?: ReactNode;
	error?: string;
	children: (ids: { id: string; describedBy?: string; invalid?: true }) => ReactNode;
	/** For a set of controls (a list): the label names a group instead of one control. */
	group?: boolean;
	align?: "center" | "start";
}) {
	const id = useId();
	const msg = `${id}-msg`;
	const labelId = `${id}-label`;
	return (
		<div
			role={group ? "group" : undefined}
			aria-labelledby={group ? labelId : undefined}
			className={cn(rowLine, "grid gap-x-6 gap-y-1.5 px-3.5 py-2.5 sm:grid-cols-[minmax(8rem,11rem)_minmax(0,1fr)]", align === "center" ? "sm:items-center" : "sm:items-start")}
		>
			{group ? (
				<span id={labelId} className="text-callout text-foreground sm:pt-1.5">
					{label}
				</span>
			) : (
				<label htmlFor={id} className={cn("text-callout text-foreground", align === "start" && "sm:pt-1.5")}>
					{label}
				</label>
			)}
			<div className="min-w-0">
				{children({ id, describedBy: error || hint ? msg : undefined, invalid: error ? true : undefined })}
				{error ? (
					<FieldError id={msg}>{error}</FieldError>
				) : hint ? (
					<p id={msg} className="mt-1.5 text-footnote text-muted-foreground">
						{hint}
					</p>
				) : null}
			</div>
		</div>
	);
}

export const inputClass = cn(fieldClass, "h-8 text-callout pointer-coarse:h-11");

export function TextRow({ label, value, onChange, error, hint, inputProps }: { label: string; value: string; onChange: (v: string) => void; error?: string; hint?: ReactNode; inputProps?: InputHTMLAttributes<HTMLInputElement> }) {
	return (
		<FieldRow label={label} error={error} hint={hint}>
			{({ id, describedBy, invalid }) => <input id={id} className={inputClass} value={value} onChange={(e) => onChange(e.target.value)} aria-describedby={describedBy} aria-invalid={invalid} {...inputProps} />}
		</FieldRow>
	);
}

export function TextAreaRow({ label, value, onChange, error, hint, rows = 2, maxLength, placeholder }: { label: string; value: string; onChange: (v: string) => void; error?: string; hint?: ReactNode; rows?: number; maxLength?: number; placeholder?: string }) {
	return (
		<FieldRow label={label} error={error} hint={hint} align="start">
			{({ id, describedBy, invalid }) => (
				<textarea id={id} rows={rows} maxLength={maxLength} placeholder={placeholder} className={cn(fieldClass, "block min-h-16 resize-y py-1.5 text-callout leading-relaxed [field-sizing:content]")} value={value} onChange={(e) => onChange(e.target.value)} aria-describedby={describedBy} aria-invalid={invalid} />
			)}
		</FieldRow>
	);
}

export function SelectRow<T extends string>({ label, value, onChange, options, error, hint }: { label: string; value: T; onChange: (v: T) => void; options: { value: T; label: string }[]; error?: string; hint?: ReactNode }) {
	return (
		<FieldRow label={label} error={error} hint={hint}>
			{({ id, describedBy, invalid }) => (
				<div className="relative">
					<select id={id} className={cn(inputClass, "appearance-none pe-9")} value={value} onChange={(e) => onChange(e.target.value as T)} aria-describedby={describedBy} aria-invalid={invalid}>
						{options.map((o) => (
							<option key={o.value} value={o.value}>
								{o.label}
							</option>
						))}
					</select>
					<svg aria-hidden="true" viewBox="0 0 16 16" className="pointer-events-none absolute end-3 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground">
						<path d="M5 6.5 8 3.5l3 3M5 9.5l3 3 3-3" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
					</svg>
				</div>
			)}
		</FieldRow>
	);
}

export function NumberRow({ label, value, onChange, error, min, max, step, suffix, hint }: { label: string; value: number; onChange: (v: number) => void; error?: string; min?: number; max?: number; step?: number; suffix?: string; hint?: ReactNode }) {
	return (
		<FieldRow label={label} error={error} hint={hint}>
			{({ id, describedBy, invalid }) => (
				<div className="flex items-center gap-3">
					<input
						id={id}
						type="number"
						inputMode="decimal"
						className={cn(inputClass, "tabular w-24 text-end")}
						value={Number.isFinite(value) ? value : ""}
						min={min}
						max={max}
						step={step}
						onChange={(e) => onChange(e.target.value === "" ? Number.NaN : Number(e.target.value))}
						aria-describedby={describedBy}
						aria-invalid={invalid}
					/>
					{suffix ? <span className="text-callout text-muted-foreground">{suffix}</span> : null}
				</div>
			)}
		</FieldRow>
	);
}

/** A setting described by its ON state, with the iOS switch on the trailing edge. */
export function SwitchRow({ label, detail, checked, onChange }: { label: string; detail?: string; checked: boolean; onChange: (v: boolean) => void }) {
	return (
		<div className={cn(rowLine, "flex min-h-11 items-center gap-4 px-3.5 py-2")}>
			<div className="min-w-0 flex-1">
				<p className="text-callout text-foreground">{label}</p>
				{detail ? <p className="text-footnote text-muted-foreground">{detail}</p> : null}
			</div>
			<Switch checked={checked} onCheckedChange={onChange} ariaLabel={label} />
		</div>
	);
}

/** A static value row (label leading, value trailing). */
export function ValueRow({ label, children }: { label: string; children: ReactNode }) {
	return (
		<div className={cn(rowLine, "grid gap-x-6 gap-y-1 px-3.5 py-2.5 sm:grid-cols-[minmax(8rem,11rem)_minmax(0,1fr)] sm:items-center")}>
			<span className="text-callout text-foreground">{label}</span>
			<div className="min-w-0 text-callout text-muted-foreground">{children}</div>
		</div>
	);
}

/**
 * A list of short strings, edited in place like a Notes list: one bordered box, items split
 * by hairlines, a remove button on each (shown on hover or focus, always on touch), and an
 * "Add …" button under it that focuses the new item.
 */
export function ListRow({ label, items, onChange, errors, path, addLabel, multiline, placeholder, hint }: { label: string; items: string[]; onChange: (v: string[]) => void; errors: FieldErrors; path: string; addLabel: string; multiline?: boolean; placeholder?: string; hint?: ReactNode }) {
	const listRef = useRef<HTMLUListElement>(null);
	return (
		<FieldRow label={label} group error={errors[path]} hint={hint} align="start">
			{() => (
				<div>
					{items.length ? (
						<ul ref={listRef} className="mb-1.5 overflow-hidden rounded-field border border-field-border bg-card shadow-control">
							{items.map((item, i) => {
								const err = errors[`${path}.${i}`];
								const errId = `${path}-${i}-error`;
								const common = {
									value: item,
									placeholder,
									"aria-label": `${label} ${i + 1}`,
									"aria-invalid": err ? (true as const) : undefined,
									"aria-describedby": err ? errId : undefined,
								};
								const change = (v: string) => onChange(items.map((x, j) => (j === i ? v : x)));
								return (
									<li key={i} className={cn("group/item border-t border-separator first:border-t-0 focus-within:shadow-[inset_0_0_0_2px_color-mix(in_srgb,var(--ring)_55%,transparent)]", err && "bg-danger-fill")}>
										<div className="flex items-start">
											{multiline ? (
												<textarea {...common} rows={1} className="block min-h-8 min-w-0 flex-1 resize-none bg-transparent px-3 py-1.5 text-callout leading-relaxed text-foreground outline-none placeholder:text-muted-foreground focus-visible:outline-none [field-sizing:content]" onChange={(e) => change(e.target.value)} />
											) : (
												<input {...common} className="h-8 min-w-0 flex-1 bg-transparent px-3 text-callout text-foreground outline-none placeholder:text-muted-foreground focus-visible:outline-none pointer-coarse:h-11" spellCheck={false} onChange={(e) => change(e.target.value)} />
											)}
											<button
												type="button"
												aria-label={`Remove ${label.toLowerCase()} ${i + 1}`}
												title="Remove"
												onClick={() => onChange(items.filter((_, j) => j !== i))}
												className="me-0.5 mt-0.5 inline-flex size-7 shrink-0 items-center justify-center rounded-md text-muted-foreground opacity-0 transition-[background-color,color,opacity] duration-150 hover:bg-danger-fill hover:text-danger focus-visible:opacity-100 group-hover/item:opacity-100 group-focus-within/item:opacity-100 pointer-coarse:size-11 pointer-coarse:opacity-100"
											>
												<Icon icon={Cancel01Icon} size={14} strokeWidth={2} />
											</button>
										</div>
										{err ? <div className="px-3 pb-2"><FieldError id={errId}>{err}</FieldError></div> : null}
									</li>
								);
							})}
						</ul>
					) : null}
					<button
						type="button"
						onClick={() => {
							onChange([...items, ""]);
							requestAnimationFrame(() => {
								const fields = listRef.current?.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>("input, textarea");
								fields?.[fields.length - 1]?.focus();
							});
						}}
						className="-ms-1.5 inline-flex h-7 items-center gap-1.5 rounded-md px-1.5 text-callout font-medium text-link transition-[background-color,scale] duration-150 hover:bg-fill active:scale-[0.96] pointer-coarse:h-11"
					>
						<Icon icon={Add01Icon} size={16} strokeWidth={2.25} />
						{addLabel}
					</button>
				</div>
			)}
		</FieldRow>
	);
}
