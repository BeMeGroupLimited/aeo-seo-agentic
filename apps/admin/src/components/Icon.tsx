/**
 * The admin's own small icon set, drawn in the spirit of SF Symbols: 16 or 20 px
 * grid, 1.5 px stroke (non-scaling), round caps and joins. Only glyphs with a
 * job are here: controls, and the sidebar's destinations (wayfinding).
 */
type Name =
	| "check"
	| "cross"
	| "selector"
	| "chevron-down"
	| "chevron-right"
	| "menu"
	| "alert"
	| "external"
	| "overview"
	| "keywords"
	| "posts"
	| "knowledge"
	| "activity"
	| "settings"
	| "sites"
	| "plus";

/** A rounded rectangle as a path, so every glyph is paths only. */
function rr(x: number, y: number, w: number, h: number, r: number) {
	return `M${x + r} ${y}h${w - 2 * r}a${r} ${r} 0 0 1 ${r} ${r}v${h - 2 * r}a${r} ${r} 0 0 1 -${r} ${r}h-${w - 2 * r}a${r} ${r} 0 0 1 -${r} -${r}v-${h - 2 * r}a${r} ${r} 0 0 1 ${r} -${r}z`;
}

/** A circle as a path. */
function circle(cx: number, cy: number, r: number) {
	return `M${cx - r} ${cy}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 -${2 * r} 0z`;
}

const PATHS: Record<Name, { box: 16 | 20; d: string[] }> = {
	check: { box: 16, d: ["M3.5 8.5l3 3 6-7"] },
	cross: { box: 16, d: ["M4.5 4.5l7 7", "M11.5 4.5l-7 7"] },
	selector: { box: 16, d: ["M5.5 6l2.5-2.5L10.5 6", "M5.5 10l2.5 2.5 2.5-2.5"] },
	"chevron-down": { box: 16, d: ["M5 6.5l3 3 3-3"] },
	"chevron-right": { box: 16, d: ["M6.5 4l4 4-4 4"] },
	menu: { box: 20, d: ["M3.5 7h13", "M3.5 13h13"] },
	alert: { box: 16, d: ["M8 1.75a6.25 6.25 0 1 0 0 12.5 6.25 6.25 0 0 0 0-12.5z", "M8 5v3.5", "M8 10.75v.25"] },
	external: { box: 16, d: ["M6.5 3.5h-3v9h9v-3", "M9.5 3.5h3v3", "M12.5 3.5L7.5 8.5"] },
	plus: { box: 16, d: ["M8 3.5v9", "M3.5 8h9"] },
	overview: { box: 20, d: [rr(3, 3, 6, 6, 1.75), rr(11, 3, 6, 6, 1.75), rr(3, 11, 6, 6, 1.75), rr(11, 11, 6, 6, 1.75)] },
	keywords: { box: 20, d: [circle(8.75, 8.75, 5.25), "M12.6 12.6L16.75 16.75"] },
	posts: { box: 20, d: [rr(4, 2.5, 12, 15, 2.5), "M7.25 7h5.5", "M7.25 10h5.5", "M7.25 13h3.25"] },
	knowledge: {
		box: 20,
		d: ["M10 5.75C8.5 4.5 6.25 4 3.5 4.25v10.5c2.75-.25 5 .25 6.5 1.5", "M10 5.75c1.5-1.25 3.75-1.75 6.5-1.5v10.5c-2.75-.25-5 .25-6.5 1.5", "M10 5.75v10.5"],
	},
	activity: { box: 20, d: ["M2.75 10.5h3l2.25-5.5 4 10 2.25-4.5h3"] },
	settings: { box: 20, d: ["M3 5.5h2.5", "M9.5 5.5H17", circle(7.5, 5.5, 2), "M3 10h7.5", "M14.5 10H17", circle(12.5, 10, 2), "M3 14.5h2.5", "M9.5 14.5H17", circle(7.5, 14.5, 2)] },
	sites: { box: 20, d: [circle(10, 10, 7), "M10 3c-1.9 1.9-2.9 4.2-2.9 7s1 5.1 2.9 7", "M10 3c1.9 1.9 2.9 4.2 2.9 7s-1 5.1-2.9 7", "M3.25 10h13.5"] },
};

export type IconName = Name;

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
