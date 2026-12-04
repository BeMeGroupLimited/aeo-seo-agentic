/**
 * Serves the built admin UI (apps/admin/dist) at `/`, with an SPA fallback to
 * index.html for client routes. It never answers under `/api` or `/internal`,
 * so those keep their own auth and JSON 404s. When the build is missing (tests, an API-only
 * deploy) nothing is mounted.
 *
 * Directory: ADMIN_DIST_DIR, or apps/admin/dist next to this checkout.
 */
import type { Env, Hono } from "hono";
import { existsSync, statSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { extname, join, normalize, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const TYPES: Record<string, string> = {
	".html": "text/html; charset=utf-8",
	".js": "text/javascript; charset=utf-8",
	".css": "text/css; charset=utf-8",
	".json": "application/json; charset=utf-8",
	".map": "application/json; charset=utf-8",
	".svg": "image/svg+xml",
	".png": "image/png",
	".ico": "image/x-icon",
	".woff2": "font/woff2",
	".txt": "text/plain; charset=utf-8",
};

/** Prefixes owned by the engine, never by the SPA. */
const RESERVED = ["/api", "/internal"];

export function defaultAdminDir(): string {
	return process.env.ADMIN_DIST_DIR ?? fileURLToPath(new URL("../../../admin/dist", import.meta.url));
}

export function mountAdminStatic<E extends Env>(app: Hono<E>, opts: { dir?: string } = {}): void {
	const root = resolve(opts.dir ?? defaultAdminDir());
	const index = join(root, "index.html");
	if (!existsSync(index)) return;

	const fileFor = (path: string): string | null => {
		let decoded: string;
		try {
			decoded = decodeURIComponent(path);
		} catch {
			return null;
		}
		if (decoded.includes("\0")) return null;
		const full = normalize(join(root, decoded));
		if (full !== root && !full.startsWith(root + sep)) return null;
		try {
			return statSync(full).isFile() ? full : null;
		} catch {
			return null;
		}
	};

	app.on(["GET", "HEAD"], "*", async (c, next) => {
		const path = c.req.path;
		if (RESERVED.some((p) => path === p || path.startsWith(`${p}/`))) return next();
		const file = fileFor(path);
		// A path with a file extension that does not exist is a real 404, not a client route.
		if (!file && extname(path) !== "") return c.text("not found", 404);
		const target = file ?? index;
		const body = await readFile(target);
		const type = TYPES[extname(target)] ?? "application/octet-stream";
		const immutable = target.startsWith(join(root, "assets") + sep);
		return c.body(body, 200, {
			"content-type": type,
			"cache-control": immutable ? "public, max-age=31536000, immutable" : "no-cache",
			"x-content-type-options": "nosniff",
			...(target === index ? { "x-frame-options": "DENY", "referrer-policy": "same-origin" } : {}),
		});
	});
}
