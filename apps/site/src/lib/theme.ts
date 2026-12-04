// Turns a site profile into the per-site CSS: custom properties and
// @font-face rules, printed inline in <head>. Every value was validated by the
// profile schema (hex colours, plain family names, URLs with no quotes or
// brackets), so none of them can end the declaration they sit in.
import { luminance, onAccent, type SiteProfile } from "./profile-schema";

const SYSTEM_SANS = 'system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif';

const SERIF = 'ui-serif, Georgia, "Noto Serif", "DejaVu Serif", "Times New Roman", serif';
const MONO = 'ui-monospace, "SF Mono", Menlo, Consolas, monospace';

function stack(family: string | undefined): string {
	if (!family || family === "system-ui" || family === "sans-serif") return SYSTEM_SANS;
	if (family === "serif") return SERIF;
	if (family === "monospace") return MONO;
	return `"${family}", ${SYSTEM_SANS}`;
}

export function themeCss(profile: SiteProfile): string {
	const { colors, fonts } = profile;
	const faces = fonts.faces
		.map(
			(face) =>
				`@font-face{font-family:"${face.family}";src:url("${face.url}")${face.url.endsWith(".woff2") ? ' format("woff2")' : ""};font-weight:${face.weight};font-style:${face.style};font-display:swap}`,
		)
		.join("");
	const dark = luminance(colors.background) < 0.2;
	// Emphasis weight: 600, or the heaviest body face the profile declares up
	// to 700, so the browser never fakes a bold the font does not ship.
	const bodyWeights = fonts.faces
		.filter((face) => face.family === fonts.body && typeof face.weight === "number")
		.map((face) => face.weight as number)
		.filter((weight) => weight <= 700);
	const strong = fonts.faces.some((face) => face.family === fonts.body && typeof face.weight === "string")
		? 600
		: bodyWeights.length > 0
			? Math.max(...bodyWeights)
			: 600;
	const vars = [
		`--c-bg:${colors.background}`,
		`--c-text:${colors.text}`,
		`--c-muted:${colors.muted}`,
		`--c-surface:${colors.surface}`,
		`--c-accent:${colors.accent}`,
		`--c-on-accent:${onAccent(colors)}`,
		`--font-body:${stack(fonts.body)}`,
		`--font-heading:${stack(fonts.heading ?? fonts.body)}`,
		`--heading-weight:${fonts.headingWeight}`,
		`--weight-strong:${strong}`,
		`color-scheme:${dark ? "dark" : "light"}`,
	].join(";");
	return `${faces}:root{${vars}}`;
}

function coversWeight(weight: number | string, target: number): boolean {
	if (typeof weight === "number") return weight === target;
	const [low, high] = weight.split(" ").map(Number);
	return target >= low && target <= high;
}

/** Font files worth preloading: the heading face and the body face, upright, at most two. */
export function fontPreloads(profile: SiteProfile): string[] {
	const { faces, heading, body, headingWeight } = profile.fonts;
	const pick = [
		faces.find((face) => face.family === heading && face.style === "normal" && coversWeight(face.weight, headingWeight)),
		faces.find((face) => face.family === body && face.style === "normal" && coversWeight(face.weight, 400)),
	];
	const urls = pick.flatMap((face) => (face && face.url.endsWith(".woff2") ? [face.url] : []));
	return [...new Set(urls)].slice(0, 2);
}
