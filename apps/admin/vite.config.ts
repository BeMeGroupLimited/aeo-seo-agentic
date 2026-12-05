import tailwindcss from "@tailwindcss/vite";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// The dev server proxies /api to the engine API. Default: the aeo-dev stack on
// 18100; set ADMIN_API_URL to point at another API (e.g. a host API with dev login).
const api = process.env.ADMIN_API_URL ?? "http://127.0.0.1:18100";
const port = Number(process.env.ADMIN_PORT ?? 18180);

export default defineConfig({
	resolve: { alias: { "@": decodeURIComponent(new URL("./src", import.meta.url).pathname) } },
	plugins: [
		// SPA mode: the build is static files plus one prerendered shell (index.html), which the
		// engine serves at / with an SPA fallback (apps/engine/src/http/admin-static.ts).
		tanstackStart({ spa: { enabled: true, prerender: { outputPath: "/index.html" } } }),
		// React's plugin must come after Start's.
		react(),
		tailwindcss(),
	],
	server: {
		host: "127.0.0.1",
		port,
		strictPort: true,
		proxy: { "/api": { target: api, changeOrigin: false } },
	},
	preview: { host: "127.0.0.1", port, strictPort: true },
	build: { target: "es2023", sourcemap: true },
	// The engine serves apps/admin/dist (index.html at its root). The server bundle only
	// exists to prerender that shell at build time, so it goes to dist-server.
	environments: {
		client: { build: { outDir: "dist" } },
		ssr: { build: { outDir: "dist-server" } },
	},
});
