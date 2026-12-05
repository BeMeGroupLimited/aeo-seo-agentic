/**
 * A site's tile: its initial on its own brand accent, like an app icon. The
 * colour is site-profile data (theme.colours.accent); the label colour is
 * whichever of white or the site's text colour reads better on it.
 */
import { contrastRatio, type Site } from "@aeo/contracts";
import type { CSSProperties } from "react";

export function SiteTile({ site, size = "regular" }: { site: Site | undefined; size?: "small" | "regular" | "large" }) {
	const c = site?.profile.theme.colours;
	const accent = c?.accent;
	const style = accent
		? ({
				"--tile-bg": accent,
				"--tile-fg": contrastRatio("#ffffff", accent) >= contrastRatio(c.text, accent) ? "#ffffff" : c.text,
			} as CSSProperties)
		: undefined;
	const initial = (site?.profile.name ?? "").trim().charAt(0).toUpperCase();
	return (
		<span className="site-tile" data-size={size} style={style} aria-hidden="true">
			{initial || null}
		</span>
	);
}
