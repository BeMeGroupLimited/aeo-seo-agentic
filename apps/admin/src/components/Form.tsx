/**
 * Form parts shared by Settings, the brand pack and the post editor. Fields
 * sit on one grid (label column, control column); errors sit under their
 * field, say how to fix it, and are tied to the control with aria-describedby.
 * The save bar appears only while something is unsaved.
 */
import { Select } from "@base-ui/react/select";
import { useId, useRef, type ReactNode, type TextareaHTMLAttributes, type InputHTMLAttributes } from "react";
import type { z } from "zod";
import { Icon } from "./Icon.tsx";

export type FieldErrors = Record<string, string>;

/** Zod or engine issues → messages keyed by dotted path ("theme.colours.text"). */
export function issuesToErrors(issues: readonly { path: readonly PropertyKey[]; message: string }[], prefix: string[] = []): FieldErrors {
	const out: FieldErrors = {};
	for (const i of issues) {
		const key = [...prefix, ...i.path.map(String)].join(".");
		if (!out[key]) out[key] = sentence(i.message);
	}
	return out;
}

/** Issues from a 400 response's details, when they have that shape. */
export function detailsToErrors(details: unknown, prefix: string[] = []): FieldErrors | null {
	if (!Array.isArray(details)) return null;
	const issues = details.filter((d): d is { path: PropertyKey[]; message: string } => Boolean(d && typeof d === "object" && Array.isArray((d as { path?: unknown }).path) && typeof (d as { message?: unknown }).message === "string"));
	return issues.length ? issuesToErrors(issues, prefix) : null;
}

export function errorsFrom<S extends z.ZodType>(schema: S, value: unknown, prefix: string[] = []): FieldErrors {
	const r = schema.safeParse(value);
	return r.success ? {} : issuesToErrors(r.error.issues, prefix);
}

/** Errors under a path prefix (a list's items, a group). */
export const errorUnder = (errors: FieldErrors, prefix: string) => Object.entries(errors).find(([k]) => k === prefix || k.startsWith(`${prefix}.`))?.[1];

const sentence = (s: string) => {
	const t = s.charAt(0).toUpperCase() + s.slice(1);
	return /[.!?]$/.test(t) ? t : `${t}.`;
};

export function FieldError({ id, children }: { id: string; children: ReactNode }) {
	return (
		<p className="field-error" id={id}>
			<Icon name="alert" />
			<span>{children}</span>
		</p>
	);
}

/** One row of the form grid: label on the left (on top on phones), control on the right. */
export function FormRow({ label, htmlFor, error, children, hint, as }: { label: string; htmlFor?: string; error?: string; children: (ids: { describedBy?: string; invalid?: true }) => ReactNode; hint?: ReactNode; as?: "group" }) {
	const errId = useId();
	const labelId = useId();
	const ctl = children({ describedBy: error ? errId : undefined, invalid: error ? true : undefined });
	return (
		<div className="form-row" role={as === "group" ? "group" : undefined} aria-labelledby={as === "group" ? labelId : undefined}>
			{as === "group" ? (
				<span className="form-label" id={labelId}>
					{label}
				</span>
			) : (
				<label className="form-label" htmlFor={htmlFor}>
					{label}
				</label>
			)}
			<div className="form-control">
				{ctl}
				{hint ? <p className="form-hint">{hint}</p> : null}
				{error ? <FieldError id={errId}>{error}</FieldError> : null}
			</div>
		</div>
	);
}

export function TextField({ label, value, onChange, error, inputProps, hint }: { label: string; value: string; onChange: (v: string) => void; error?: string; inputProps?: InputHTMLAttributes<HTMLInputElement>; hint?: ReactNode }) {
	const id = useId();
	return (
		<FormRow label={label} htmlFor={id} error={error} hint={hint}>
			{({ describedBy, invalid }) => <input id={id} className="input" value={value} onChange={(e) => onChange(e.target.value)} aria-describedby={describedBy} aria-invalid={invalid} {...inputProps} />}
		</FormRow>
	);
}

export function NumberField({ label, value, onChange, error, min, max, step, suffix }: { label: string; value: number; onChange: (v: number) => void; error?: string; min?: number; max?: number; step?: number; suffix?: string }) {
	const id = useId();
	return (
		<FormRow label={label} htmlFor={id} error={error}>
			{({ describedBy, invalid }) => (
				<span className="input-affix">
					<input
						id={id}
						className="input input-number tabular"
						type="number"
						inputMode="decimal"
						value={Number.isFinite(value) ? value : ""}
						min={min}
						max={max}
						step={step}
						onChange={(e) => onChange(e.target.value === "" ? Number.NaN : Number(e.target.value))}
						aria-describedby={describedBy}
						aria-invalid={invalid}
					/>
					{suffix ? <span className="input-suffix">{suffix}</span> : null}
				</span>
			)}
		</FormRow>
	);
}

export function TextArea(props: TextareaHTMLAttributes<HTMLTextAreaElement>) {
	return <textarea {...props} className={`input textarea ${props.className ?? ""}`} rows={props.rows ?? 3} />;
}

export function TextAreaField({ label, value, onChange, error, rows, hint, maxLength }: { label: string; value: string; onChange: (v: string) => void; error?: string; rows?: number; hint?: ReactNode; maxLength?: number }) {
	const id = useId();
	return (
		<FormRow label={label} htmlFor={id} error={error} hint={hint}>
			{({ describedBy, invalid }) => <TextArea id={id} value={value} rows={rows} maxLength={maxLength} onChange={(e) => onChange(e.target.value)} aria-describedby={describedBy} aria-invalid={invalid} />}
		</FormRow>
	);
}

/**
 * A list of short strings: one input per item, Remove beside each, Add at
 * the end. New items get focus.
 */
export function ListField({ label, items, onChange, errors, path, addLabel, multiline, placeholder, short }: { label: string; items: string[]; onChange: (v: string[]) => void; errors: FieldErrors; path: string; addLabel: string; multiline?: boolean; placeholder?: string; short?: boolean }) {
	const listRef = useRef<HTMLUListElement>(null);
	const groupError = errors[path];
	return (
		<FormRow label={label} as="group" error={groupError}>
			{() => (
				<div className="list-field" data-short={short ? "" : undefined}>
					{items.length ? (
						<ul className="list-field-items" ref={listRef}>
							{items.map((item, i) => {
								const err = errors[`${path}.${i}`];
								const errId = `${path}-${i}-error`;
								const common = {
									value: item,
									"aria-label": `${label} ${i + 1}`,
									"aria-invalid": err ? (true as const) : undefined,
									"aria-describedby": err ? errId : undefined,
									placeholder,
								};
								return (
									<li key={i} className="list-field-item">
										<div className="list-field-row">
											{multiline ? (
												<TextArea {...common} rows={2} onChange={(e) => onChange(items.map((x, j) => (j === i ? e.target.value : x)))} />
											) : (
												<input {...common} className="input" onChange={(e) => onChange(items.map((x, j) => (j === i ? e.target.value : x)))} />
											)}
											<button className="icon-btn" type="button" aria-label={`Remove ${label.toLowerCase()} ${i + 1}`} onClick={() => onChange(items.filter((_, j) => j !== i))}>
												<Icon name="cross" />
											</button>
										</div>
										{err ? <FieldError id={errId}>{err}</FieldError> : null}
									</li>
								);
							})}
						</ul>
					) : null}
					<button
						className="btn btn-quiet btn-add"
						type="button"
						onClick={() => {
							onChange([...items, ""]);
							requestAnimationFrame(() => {
								const fields = listRef.current?.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>("input, textarea");
								fields?.[fields.length - 1]?.focus();
							});
						}}
					>
						{addLabel}
					</button>
				</div>
			)}
		</FormRow>
	);
}

/** A titled group of form rows, separated from the next by space and a hairline. */
export function FormSection({ title, children, id, actions }: { title?: string; children: ReactNode; id?: string; actions?: ReactNode }) {
	return (
		<section className="form-section" aria-labelledby={title ? id : undefined}>
			{title ? (
				<div className="form-section-head">
					<h2 className="block-title" id={id}>
						{title}
					</h2>
					{actions}
				</div>
			) : null}
			<div className="form-grid">{children}</div>
		</section>
	);
}

/**
 * The floating save bar: ink, bottom centre, the same surface as the bulk
 * bar. It exists only while there are unsaved changes.
 */
export function SaveBar({ onSave, onDiscard, saving, label = "Unsaved changes", saveLabel = "Save changes" }: { onSave: () => void; onDiscard: () => void; saving: boolean; label?: string; saveLabel?: string }) {
	return (
		<div className="bulkbar savebar" role="region" aria-label="Unsaved changes">
			<span className="bulkbar-count">{label}</span>
			<button className="bulkbar-btn" type="button" onClick={onDiscard} disabled={saving}>
				Discard
			</button>
			<button className="bulkbar-btn bulkbar-primary" type="button" onClick={onSave} disabled={saving}>
				{saving ? "Saving…" : saveLabel}
			</button>
		</div>
	);
}

/** A Base UI select, the same control as the template picker in Keywords. */
export function Choice<T extends string>({ value, onChange, options, label, id, describedBy, invalid, className, align }: { value: T; onChange: (v: T) => void; options: { value: T; label: string }[]; label?: string; id?: string; describedBy?: string; invalid?: true; className?: string; align?: "start" | "end" }) {
	return (
		<Select.Root value={value} onValueChange={(v) => v !== null && onChange(v as T)}>
			<Select.Trigger id={id} className={`select-trigger ${className ?? ""}`} aria-label={label} aria-describedby={describedBy} aria-invalid={invalid}>
				<Select.Value>{(v: T) => options.find((o) => o.value === v)?.label ?? String(v)}</Select.Value>
				<Select.Icon>
					<Icon name="selector" />
				</Select.Icon>
			</Select.Trigger>
			<Select.Portal>
				<Select.Positioner className="positioner" sideOffset={4} alignItemWithTrigger={false} align={align ?? "start"}>
					<Select.Popup className="popup popup-scroll">
						<Select.List>
							{options.map((o) => (
								<Select.Item key={o.value} value={o.value} className="popup-item">
									<Select.ItemText className="popup-item-text">{o.label}</Select.ItemText>
									<Select.ItemIndicator className="popup-item-check">
										<Icon name="check" />
									</Select.ItemIndicator>
								</Select.Item>
							))}
						</Select.List>
					</Select.Popup>
				</Select.Positioner>
			</Select.Portal>
		</Select.Root>
	);
}

export function ChoiceField<T extends string>({ label, value, onChange, options, error }: { label: string; value: T; onChange: (v: T) => void; options: { value: T; label: string }[]; error?: string }) {
	const id = useId();
	return (
		<FormRow label={label} htmlFor={id} error={error}>
			{({ describedBy, invalid }) => <Choice id={id} value={value} onChange={onChange} options={options} describedBy={describedBy} invalid={invalid} className="select-field" />}
		</FormRow>
	);
}
