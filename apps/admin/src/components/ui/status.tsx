/**
 * A real state in words, on a soft tint of its colour. Never colour alone, never a
 * decorative dot: the word is the information.
 */
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import type { Tone } from "@/lib/format";

const tones: Record<Tone, string> = {
	success: "bg-success-fill text-success",
	warning: "bg-warning-fill text-warning",
	danger: "bg-danger-fill text-danger",
	neutral: "bg-fill text-muted-foreground",
};

export function Status({ tone = "neutral", children, className }: { tone?: Tone; children: ReactNode; className?: string }) {
	return <span className={cn("inline-flex h-5 shrink-0 items-center whitespace-nowrap rounded-md px-1.5 text-footnote font-medium", tones[tone], className)}>{children}</span>;
}
