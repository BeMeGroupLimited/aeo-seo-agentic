/**
 * One candidate in the list column, like a message in Mail: a template glyph to scan by
 * (it turns into a selection box on hover, focus or while selecting), the question on up
 * to two lines, and a meta line with the template and score and AI gap drawn as signal
 * bars. Approve and reject are small icon buttons at the end, shown where the eye already
 * is (hover, focus, the keyboard cursor) and always on touch. Rows are inset pills: grey
 * on hover and under the cursor, a blue tint when shown in the details pane or selected.
 * No row animation: decisions apply instantly.
 */
import type { Keyword, KeywordStatus } from "@aeo/contracts";
import { Cancel01Icon, Tick02Icon } from "@hugeicons/core-free-icons";
import { useEffect, useRef, useState } from "react";
import { Icon } from "@/components/ui/icon";
import { SignalMeter } from "@/components/ui/meter";
import { Tile } from "@/components/ui/tile";
import { score100, TEMPLATE_LABELS } from "@/lib/format";
import { templateGlyph } from "@/lib/glyphs";
import { cn } from "@/lib/utils";
import { Check } from "./Check.tsx";

export interface RowProps {
	k: Keyword;
	status: KeywordStatus;
	isCursor: boolean;
	isOpen: boolean;
	isSelected: boolean;
	/** Selecting (any row selected, or Select mode on touch): every row shows its selection box. */
	selecting: boolean;
	/** Touch screen: no hover, so the box shows only while selecting. */
	touch: boolean;
	isEditing: boolean;
	buttonRef: (el: HTMLButtonElement | null) => void;
	onFocus: () => void;
	onOpen: () => void;
	onToggle: (on: boolean) => void;
	onApprove: () => void;
	onReject: () => void;
	onSave: (question: string) => Promise<string | null>;
	onCancelEdit: () => void;
}

export function KeywordRow(p: RowProps) {
	const { k } = p;
	const gap = score100(k.aiGap);
	const rank = score100(k.score);
	const glyph = templateGlyph(k.template);
	const template = k.template ? TEMPLATE_LABELS[k.template] : "No template yet";
	const lit = p.isCursor || p.isOpen || p.isSelected;
	const tint = p.isOpen || p.isSelected;
	const showCheck = p.isSelected || p.selecting;
	return (
		<div
			role="row"
			data-cursor={p.isCursor ? "" : undefined}
			className={cn(
				"group/row relative grid grid-cols-[1.5rem_minmax(0,1fr)_auto] items-start gap-x-3 rounded-lg px-3 py-2 pointer-coarse:grid-cols-[2.75rem_minmax(0,1fr)_auto]",
				tint ? "bg-selection" : p.isCursor ? "bg-fill" : "hover:bg-fill",
			)}
		>
			<div role="cell" className="flex h-5 w-6 items-center justify-start pointer-coarse:size-11 pointer-coarse:justify-center">
				{/* The glyph says what kind of page this becomes; it gives way to the selection box when you reach for it. */}
				<span title={template} className={cn("inline-flex", showCheck ? "hidden" : !p.touch && "group-hover/row:hidden group-focus-within/row:hidden")}>
					<Tile icon={glyph.icon} tint={glyph.tint} />
				</span>
				<span className={cn(showCheck ? "inline-flex" : p.touch ? "hidden" : "hidden group-hover/row:inline-flex group-focus-within/row:inline-flex")}>
					<Check checked={p.isSelected} onChange={p.onToggle} label={`Select “${k.question}”`} />
				</span>
			</div>

			<div role="cell" className="min-w-0">
				{p.isEditing ? (
					<QuestionEditor initial={k.question} onSave={p.onSave} onCancel={p.onCancelEdit} />
				) : (
					<button
						ref={p.buttonRef}
						data-kw-open=""
						type="button"
						onFocus={p.onFocus}
						onClick={p.onOpen}
						aria-expanded={p.isOpen}
						className="-mx-1 block w-[calc(100%+0.5rem)] rounded-md px-1 text-start outline-none focus-visible:outline-none"
					>
						<span className="line-clamp-2 text-body text-foreground">{k.question}</span>
						<span className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-footnote text-muted-foreground">
							<span>{template}</span>
							<span aria-hidden="true">·</span>
							<SignalMeter value={rank} label="Score" />
							<span aria-hidden="true">·</span>
							<span className="tabular">AI gap {gap ?? "–"}</span>
						</span>
					</button>
				)}
			</div>

			<div role="cell" className={cn("flex h-5 items-center gap-0.5 opacity-0 group-hover/row:opacity-100 group-focus-within/row:opacity-100 pointer-coarse:opacity-100", lit && "opacity-100")}>
				{p.status !== "approved" && p.status !== "used" ? (
					<RowAction label={`Approve “${k.question}”`} title="Approve (A)" icon={Tick02Icon} tone="approve" onClick={p.onApprove} />
				) : null}
				{p.status !== "rejected" && p.status !== "used" ? (
					<RowAction label={`Reject “${k.question}”`} title="Reject (R)" icon={Cancel01Icon} tone="reject" onClick={p.onReject} />
				) : null}
			</div>
		</div>
	);
}

/** Small icon buttons at the end of the row; 40px targets on touch. */
function RowAction({ label, title, icon, tone, onClick }: { label: string; title: string; icon: typeof Tick02Icon; tone: "approve" | "reject"; onClick: () => void }) {
	return (
		<button
			type="button"
			aria-label={label}
			title={title}
			onClick={onClick}
			className={cn(
				"inline-flex size-7 items-center justify-center rounded-md text-muted-foreground outline-none transition-[background-color,color,scale] duration-150 enabled:active:scale-[0.96] pointer-coarse:size-10",
				tone === "approve" ? "hover:bg-success-fill hover:text-success" : "hover:bg-danger-fill hover:text-danger",
			)}
		>
			<Icon icon={icon} size={15} strokeWidth={2} />
		</button>
	);
}

function QuestionEditor({ initial, onSave, onCancel }: { initial: string; onSave: (q: string) => Promise<string | null>; onCancel: () => void }) {
	const [value, setValue] = useState(initial);
	const [error, setError] = useState<string | null>(null);
	const [saving, setSaving] = useState(false);
	const ref = useRef<HTMLInputElement>(null);
	useEffect(() => {
		ref.current?.focus();
		ref.current?.select();
	}, []);
	const save = async () => {
		if (saving) return;
		setSaving(true);
		const err = await onSave(value);
		setSaving(false);
		if (err) setError(err);
	};
	return (
		<div>
			<input
				ref={ref}
				value={value}
				aria-label="Question"
				aria-invalid={error ? true : undefined}
				aria-describedby={error ? "kw-edit-error" : "kw-edit-hint"}
				onChange={(e) => {
					setValue(e.target.value);
					setError(null);
				}}
				onKeyDown={(e) => {
					if (e.key === "Enter") {
						e.preventDefault();
						void save();
					} else if (e.key === "Escape") {
						e.preventDefault();
						e.stopPropagation();
						onCancel();
					}
				}}
				onBlur={() => {
					if (value.trim() === initial) onCancel();
					else void save();
				}}
				className="h-8 w-full rounded-md border border-ring bg-card px-2.5 text-body text-foreground shadow-[0_0_0_3px_color-mix(in_srgb,var(--ring)_20%,transparent)] outline-none aria-invalid:border-danger"
			/>
			{error ? (
				<p id="kw-edit-error" className="mt-1 px-0.5 text-footnote text-danger">
					{error}
				</p>
			) : (
				<p id="kw-edit-hint" className="mt-1 px-0.5 text-footnote text-muted-foreground">
					Enter saves, Esc cancels
				</p>
			)}
		</div>
	);
}
