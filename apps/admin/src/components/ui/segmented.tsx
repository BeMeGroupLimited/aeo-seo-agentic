/**
 * The view switcher (beUI Tabs, segment variant): muted labels, and a grey pill that glides
 * to the chosen one. Arrow keys move and select.
 */
import { Tabs, TabsList, TabsTrigger } from "@/components/motion/tabs";
import { cn } from "@/lib/utils";

export interface Segment<T extends string> {
	value: T;
	label: string;
	count?: number;
}

export function Segmented<T extends string>({ value, onChange, segments, label, className, size = "md" }: { value: T; onChange: (v: T) => void; segments: Segment<T>[]; label: string; className?: string; size?: "sm" | "md" }) {
	return (
		<Tabs<T> variant="segment" value={value} onValueChange={onChange} className={className}>
			<TabsList aria-label={label} wrapperClassName="w-auto">
				{segments.map((s) => (
					<TabsTrigger key={s.value} value={s.value} className={cn("gap-1.5 font-medium", size === "sm" ? "h-7 px-2.5 text-callout" : "h-8 px-3 text-callout pointer-coarse:h-10")}>
						{s.label}
						{s.count !== undefined ? <span className="tabular text-muted-foreground">{s.count}</span> : null}
					</TabsTrigger>
				))}
			</TabsList>
		</Tabs>
	);
}
