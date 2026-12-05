import type { ReactNode } from "react";

export function Kbd({ children }: { children: ReactNode }) {
	return <kbd className="inline-flex h-5 min-w-5 items-center justify-center rounded-[5px] border border-border bg-card px-1.5 font-sans text-caption font-semibold text-muted-foreground">{children}</kbd>;
}
