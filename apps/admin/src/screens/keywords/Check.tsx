/**
 * A small selection mark: a 16px rounded square that fills with ink and a tick, like a
 * macOS list checkbox. Base UI underneath (role, Space, label).
 */
import { Checkbox } from "@base-ui/react/checkbox";
import { cn } from "@/lib/utils";

export function Check({ checked, indeterminate, onChange, label, className }: { checked: boolean; indeterminate?: boolean; onChange: (on: boolean) => void; label: string; className?: string }) {
	return (
		<Checkbox.Root
			checked={checked}
			indeterminate={indeterminate}
			onCheckedChange={(on) => onChange(on)}
			aria-label={label}
			className={cn(
				// The visible mark is 16px; the hit area is 28px (44px on touch).
				"group/check relative inline-flex size-7 shrink-0 items-center justify-center rounded-md outline-none pointer-coarse:size-11",
				className,
			)}
		>
			<span
				aria-hidden="true"
				className="inline-flex size-4 items-center justify-center rounded-[4px] border border-field-border bg-card text-primary-foreground shadow-control transition-[background-color,border-color] duration-100 group-hover/check:border-muted-foreground group-data-[checked]/check:border-primary group-data-[checked]/check:bg-primary group-data-[indeterminate]/check:border-primary group-data-[indeterminate]/check:bg-primary"
			>
				<Checkbox.Indicator keepMounted={false} className="inline-flex">
					{indeterminate ? (
						<svg viewBox="0 0 12 12" className="size-2.5"><path d="M3 6h6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /></svg>
					) : (
						<svg viewBox="0 0 12 12" className="size-2.5"><path d="M2.5 6.2 5 8.6l4.6-5.1" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>
					)}
				</Checkbox.Indicator>
			</span>
		</Checkbox.Root>
	);
}
