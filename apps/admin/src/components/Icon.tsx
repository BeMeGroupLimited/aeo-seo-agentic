/**
 * The admin's own small icon set: drawn on a 16 or 20 px grid, 1.5 px stroke
 * (non-scaling), round caps. Only glyphs with a job are here; nothing decorative.
 */
type Name = "check" | "cross" | "selector" | "chevron-down" | "menu" | "alert" | "external";

const PATHS: Record<Name, { box: 16 | 20; d: string[] }> = {
	check: { box: 16, d: ["M3.5 8.5l3 3 6-7"] },
	cross: { box: 16, d: ["M4.5 4.5l7 7", "M11.5 4.5l-7 7"] },
	selector: { box: 16, d: ["M5.5 6l2.5-2.5L10.5 6", "M5.5 10l2.5 2.5 2.5-2.5"] },
	"chevron-down": { box: 16, d: ["M5 6.5l3 3 3-3"] },
	menu: { box: 20, d: ["M3.5 7h13", "M3.5 13h13"] },
	alert: { box: 16, d: ["M8 1.75a6.25 6.25 0 1 0 0 12.5 6.25 6.25 0 0 0 0-12.5z", "M8 5v3.5", "M8 10.75v.25"] },
	external: { box: 16, d: ["M6.5 3.5h-3v9h9v-3", "M9.5 3.5h3v3", "M12.5 3.5L7.5 8.5"] },
};

export function Icon({ name, size }: { name: Name; size?: 16 | 20 }) {
	const p = PATHS[name];
	const s = size ?? p.box;
	return (
		<svg className="icon" width={s} height={s} viewBox={`0 0 ${p.box} ${p.box}`} aria-hidden="true" focusable="false">
			{p.d.map((d) => (
				<path key={d} d={d} />
			))}
		</svg>
	);
}
