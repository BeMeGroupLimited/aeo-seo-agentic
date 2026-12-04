import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// The dev server proxies /api to the engine API. Default: the aeo-dev stack on
// 18100; set ADMIN_API_URL to point at another API (e.g. a host API with dev login).
const api = process.env.ADMIN_API_URL ?? "http://127.0.0.1:18100";

export default defineConfig({
	plugins: [react()],
	server: {
		host: "127.0.0.1",
		port: Number(process.env.ADMIN_PORT ?? 18180),
		strictPort: true,
		proxy: { "/api": { target: api, changeOrigin: false } },
	},
	preview: { host: "127.0.0.1", port: Number(process.env.ADMIN_PORT ?? 18180), strictPort: true },
	build: { target: "es2023", sourcemap: true },
});
