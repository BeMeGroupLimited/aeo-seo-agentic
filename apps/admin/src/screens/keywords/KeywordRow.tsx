/**
 * One candidate: a two-line row like Mail. The question is the line you read; template
 * and intent sit under it; score and AI gap are the figures on the right. Approve and
 * reject are small icon buttons at the end of the row, shown where the eye already is
 * (hover, focus, the keyboard cursor) and always on touch. Rows are inset pills: grey on
 * hover and under the keyboard cursor, a blue tint when open or selected. No row
 * animation: decisions apply instantly.
 */
import type { Keyword, KeywordStatus } from "@aeo/contracts";
import { Cancel01Icon, Tick02Icon } from "@hugeicons/core-free-icons";
import { useEffect, useRef, useState } from "react";
import { Icon } from "@/components/ui/icon";
import { INTENT_LABELS, score100, TEMPLATE_LABELS } from "@/lib/format";
import { cn } from "@/lib/utils";
import { Check } from "./Check.tsx";

export interface RowProps {
	k: Keyword;
	status: KeywordStatus;
	isCursor: boolean;
	isOpen: boolean;
	isSelected: boolean;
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

/**
 * Shared column template, also used by the header row. Score comes first because the list
 * is ranked by it; AI gap beside it says how much answer engines leave open. On phones the
 * figures fold into the meta line and the actions drop under the question.
 */
export const ROW_GRID = "grid grid-cols-[2.25rem_minmax(0,1fr)_auto] sm:grid-cols-[2.25rem_minmax(0,1fr)_3.5rem_3.5rem_4.25rem] items-center";

export function KeywordRow(p: RowProps) {
	const { k } = p;
	const gap = score100(k.aiGap);
	const rank = score100(k.score);
	const meta = [k.template ? TEMPLATE_LABELS[k.template] : null, k.intent ? INTENT_LABELS[k.intent] : null].filter(Boolean).join(" · ");
	const lit = p.isCursor || p.isOpen || p.isSelected;
	const tint = p.isOpen || p.isSelected;
	return (
		<div
			role="row"
			data-cursor={p.isCursor ? "" : undefined}
			className={cn(
				ROW_GRID,
				"group/row relative min-h-[3.25rem] rounded-lg pe-1.5",
				tint ? "bg-selection" : p.isCursor ? "bg-fill" : "hover:bg-fill",
			)}
		>
			<div role="cell" className="flex justify-center ps-1 max-sm:self-start max-sm:pt-2">
				<Check checked={p.isSelected} onChange={p.onToggle} label={`Select “${k.question}”`} />
			</div>

			<div role="cell" className="min-w-0 py-2 pe-3">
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
						className="-mx-1.5 -my-0.5 block w-[calc(100%+0.75rem)] rounded-md px-1.5 py-0.5 text-start outline-none focus-visible:outline-none"
					>
						<span className="block text-body text-foreground">{k.question}</span>
						<span className="block text-footnote text-muted-foreground">
							{meta || "No template yet"}
							{rank !== null ? <span className="tabular sm:hidden"> · Score {rank}</span> : null}
						</span>
					</button>
				)}
			</div>

			<div role="cell" className="hidden pe-2 text-end sm:block">
				<Figure value={rank} strong />
			</div>
			<div role="cell" className="hidden pe-2 text-end sm:block">
				<Figure value={gap} />
			</div>

			<div role="cell" className={cn("flex items-center justify-end gap-0.5 sm:opacity-0 sm:group-hover/row:opacity-100 sm:group-focus-within/row:opacity-100 pointer-coarse:opacity-100", lit && "sm:opacity-100")}>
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

function Figure({ value, strong }: { value: number | null; strong?: boolean }) {
	if (value === null)
		return (
			<span className="text-muted-foreground" aria-label="Not set">
				–
			</span>
		);
	return <span className={cn("tabular text-callout", strong ? "font-semibold text-foreground" : "text-muted-foreground")}>{value}</span>;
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
