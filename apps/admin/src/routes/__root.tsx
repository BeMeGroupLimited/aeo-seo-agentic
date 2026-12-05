/// <reference types="vite/client" />
import type { QueryClient } from "@tanstack/react-query";
import { createRootRouteWithContext, HeadContent, Outlet, Scripts } from "@tanstack/react-router";
import { MotionConfig } from "motion/react";
import type { ReactNode } from "react";
import { NotFound } from "@/screens/NotFound";
import { THEME_SCRIPT } from "@/lib/theme";
import appCss from "@/styles/app.css?url";

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
	head: () => ({
		meta: [
			{ charSet: "utf-8" },
			{ name: "viewport", content: "width=device-width, initial-scale=1, viewport-fit=cover" },
			{ name: "theme-color", content: "#09090b" },
			{ title: "KDI" },
		],
		links: [
			{ rel: "preload", href: "/fonts/InterVariable.woff2", as: "font", type: "font/woff2", crossOrigin: "anonymous" },
			{ rel: "stylesheet", href: appCss },
			{ rel: "icon", href: "data:," },
		],
	}),
	shellComponent: RootDocument,
	component: () => (
		// Every Motion component follows the reader's reduced-motion setting.
		<MotionConfig reducedMotion="user">
			<Outlet />
		</MotionConfig>
	),
	notFoundComponent: NotFound,
});

function RootDocument({ children }: { children: ReactNode }) {
	return (
		<html lang="en" suppressHydrationWarning>
			<head>
				{/* Set the theme before first paint, so dark mode never flashes light. */}
				<script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
				<HeadContent />
			</head>
			<body>
				{children}
				<Scripts />
			</body>
		</html>
	);
}
