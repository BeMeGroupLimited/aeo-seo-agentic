/**
 * Text tabs with counts, the same pattern as Keywords: the selection lives in
 * the URL (?tab=), arrows move between tabs, the panel follows.
 */
import type { KeyboardEvent, ReactNode } from "react";

export interface TabItem<T extends string> {
	id: T;
	label: string;
	count?: number;
}

export function Tabs<T extends string>({ items, value, onChange, label, idPrefix, trailing }: { items: TabItem<T>[]; value: T; onChange: (id: T) => void; label: string; idPrefix: string; trailing?: ReactNode }) {
	const onKey = (e: KeyboardEvent) => {
		if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
		e.preventDefault();
		const i = items.findIndex((t) => t.id === value);
		const next = items[(i + (e.key === "ArrowRight" ? 1 : items.length - 1)) % items.length]!;
		onChange(next.id);
		requestAnimationFrame(() => document.getElementById(`${idPrefix}-${next.id}`)?.focus());
	};
	return (
		<div className="tabs-bar">
			<div className="tabs" role="tablist" aria-label={label}>
				{items.map((t) => (
					<button
						key={t.id}
						type="button"
						role="tab"
						id={`${idPrefix}-${t.id}`}
						aria-selected={value === t.id}
						aria-controls={`${idPrefix}-panel`}
						tabIndex={value === t.id ? 0 : -1}
						className="tab"
						onClick={() => onChange(t.id)}
						onKeyDown={onKey}
					>
						{t.label}
						{t.count !== undefined ? <span className="tab-count">{t.count}</span> : null}
					</button>
				))}
			</div>
			{trailing ? <div className="tabs-trailing">{trailing}</div> : null}
		</div>
	);
}
