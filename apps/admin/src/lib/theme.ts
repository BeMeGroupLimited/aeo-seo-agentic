/**
 * Appearance: follow the system, or force light or dark. Stored per browser. The
 * resolved theme sits on <html data-theme>, set before first paint by THEME_SCRIPT.
 */
import { useSyncExternalStore } from "react";

export type Appearance = "system" | "light" | "dark";
const KEY = "kdi.appearance";
const listeners = new Set<() => void>();

export const THEME_SCRIPT = `(function(){try{var a=localStorage.getItem("${KEY}")||"system";var d=a==="dark"||(a==="system"&&matchMedia("(prefers-color-scheme: dark)").matches);document.documentElement.dataset.theme=d?"dark":"light";}catch(e){document.documentElement.dataset.theme="light";}})();`;

function read(): Appearance {
	if (typeof localStorage === "undefined") return "system";
	const v = localStorage.getItem(KEY);
	return v === "light" || v === "dark" ? v : "system";
}

function resolve(a: Appearance): "light" | "dark" {
	if (a !== "system") return a;
	return typeof matchMedia !== "undefined" && matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

/** Swap the theme with every transition suppressed for one frame, so colours change at once instead of smearing. */
function apply(a: Appearance) {
	const root = document.documentElement;
	const style = document.createElement("style");
	style.textContent = "*,*::before,*::after{transition:none!important}";
	document.head.appendChild(style);
	root.dataset.theme = resolve(a);
	const meta = document.querySelector('meta[name="theme-color"]');
	meta?.setAttribute("content", root.dataset.theme === "dark" ? "#000000" : "#f2f2f7");
	void getComputedStyle(root).opacity;
	requestAnimationFrame(() => style.remove());
}

export function setAppearance(a: Appearance) {
	localStorage.setItem(KEY, a);
	apply(a);
	for (const l of listeners) l();
}

if (typeof window !== "undefined") {
	matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => {
		if (read() === "system") apply("system");
	});
}

export function useAppearance(): Appearance {
	return useSyncExternalStore(
		(cb) => {
			listeners.add(cb);
			return () => listeners.delete(cb);
		},
		read,
		() => "system",
	);
}
