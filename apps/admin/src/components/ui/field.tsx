/**
 * Form fields. A visible label above, the field, then either a hint or the error that
 * says how to fix it. Fields keep a 3:1 edge so they read as fields, and grow a blue
 * ring on focus.
 */
import { forwardRef, useId, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from "react";
import { cn } from "@/lib/utils";

export const fieldClass =
	"w-full rounded-field border border-field-border bg-card px-3 text-body shadow-control text-foreground outline-none transition-[border-color,box-shadow] duration-150 placeholder:text-muted-foreground hover:border-muted-foreground focus:border-primary focus:shadow-[0_0_0_3px_color-mix(in_srgb,var(--ring)_20%,transparent)] focus-visible:outline-none disabled:opacity-50 aria-invalid:border-danger aria-invalid:focus:shadow-[0_0_0_4px_color-mix(in_srgb,var(--danger)_20%,transparent)]";

function FieldShell({ id, label, hint, error, children, className, labelHidden }: { id: string; label: ReactNode; hint?: ReactNode; error?: ReactNode; children: ReactNode; className?: string; labelHidden?: boolean }) {
	return (
		<div className={cn("min-w-0", className)}>
			<label htmlFor={id} className={cn("mb-1.5 block text-callout font-medium text-foreground", labelHidden && "sr-only")}>
				{label}
			</label>
			{children}
			{error ? (
				<p id={`${id}-msg`} className="mt-1.5 text-footnote text-danger">
					{error}
				</p>
			) : hint ? (
				<p id={`${id}-msg`} className="mt-1.5 text-footnote text-muted-foreground">
					{hint}
				</p>
			) : null}
		</div>
	);
}

type Common = { label: ReactNode; hint?: ReactNode; error?: ReactNode; className?: string; labelHidden?: boolean };

export const TextField = forwardRef<HTMLInputElement, Common & Omit<InputHTMLAttributes<HTMLInputElement>, "className">>(function TextField({ label, hint, error, className, labelHidden, id, ...props }, ref) {
	const auto = useId();
	const fid = id ?? auto;
	return (
		<FieldShell id={fid} label={label} hint={hint} error={error} className={className} labelHidden={labelHidden}>
			<input ref={ref} id={fid} aria-invalid={error ? true : undefined} aria-describedby={error || hint ? `${fid}-msg` : undefined} className={cn(fieldClass, "h-9 pointer-coarse:h-11")} {...props} />
		</FieldShell>
	);
});

export const TextArea = forwardRef<HTMLTextAreaElement, Common & Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, "className">>(function TextArea({ label, hint, error, className, labelHidden, id, rows = 4, ...props }, ref) {
	const auto = useId();
	const fid = id ?? auto;
	return (
		<FieldShell id={fid} label={label} hint={hint} error={error} className={className} labelHidden={labelHidden}>
			<textarea ref={ref} id={fid} rows={rows} aria-invalid={error ? true : undefined} aria-describedby={error || hint ? `${fid}-msg` : undefined} className={cn(fieldClass, "block min-h-20 resize-y py-2 leading-relaxed")} {...props} />
		</FieldShell>
	);
});

export const SelectField = forwardRef<HTMLSelectElement, Common & Omit<SelectHTMLAttributes<HTMLSelectElement>, "className"> & { children: ReactNode }>(function SelectField({ label, hint, error, className, labelHidden, id, children, ...props }, ref) {
	const auto = useId();
	const fid = id ?? auto;
	return (
		<FieldShell id={fid} label={label} hint={hint} error={error} className={className} labelHidden={labelHidden}>
			<div className="relative">
				<select ref={ref} id={fid} aria-invalid={error ? true : undefined} aria-describedby={error || hint ? `${fid}-msg` : undefined} className={cn(fieldClass, "h-9 appearance-none pe-9 pointer-coarse:h-11")} {...props}>
					{children}
				</select>
				<svg aria-hidden="true" viewBox="0 0 16 16" className="pointer-events-none absolute end-3.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground">
					<path d="M5 6.5 8 3.5l3 3M5 9.5l3 3 3-3" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
				</svg>
			</div>
		</FieldShell>
	);
});
