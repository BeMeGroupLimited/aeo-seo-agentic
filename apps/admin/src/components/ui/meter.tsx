/**
 * A 0–100 value as four rising bars, like the priority glyph in the owner's references:
 * read at a glance in a list, with the number beside it for precision.
 */
import { cn } from "@/lib/utils";

export function SignalMeter({ value, label, showValue = true, className }: { value: number | null; label: string; showValue?: boolean; className?: string }) {
	const v = value ?? 0;
	const lit = value === null ? 0 : Math.max(1, Math.ceil(v / 25));
	return (
		<span className={cn("inline-flex items-center gap-1.5", className)} title={value === null ? `${label}: not scored` : `${label}: ${Math.round(v)} of 100`}>
			<span aria-hidden="true" className="inline-flex h-3 items-end gap-[2px]">
				{[0, 1, 2, 3].map((i) => (
					<span key={i} className={cn("w-[3px] rounded-[1px]", i < lit ? "bg-foreground/80" : "bg-fill-strong")} style={{ height: `${4 + i * 2.5}px` }} />
				))}
			</span>
			{showValue ? <span className="text-footnote text-muted-foreground tabular">{value === null ? "–" : Math.round(v)}</span> : <span className="sr-only">{value === null ? `${label} not scored` : `${label} ${Math.round(v)}`}</span>}
		</span>
	);
}
