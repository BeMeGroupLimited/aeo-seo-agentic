import { useSyncExternalStore } from "react";

/** True while the media query matches. False on the server. */
export function useMedia(query: string): boolean {
	return useSyncExternalStore(
		(cb) => {
			const m = matchMedia(query);
			m.addEventListener("change", cb);
			return () => m.removeEventListener("change", cb);
		},
		() => matchMedia(query).matches,
		() => false,
	);
}

/** The desktop layout (sidebar, side inspectors) starts here. */
export const DESKTOP = "(min-width: 64rem)";
