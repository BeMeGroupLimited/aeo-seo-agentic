/**
 * Renderer port for JS-rendered pages (e.g. a Vite SPA). The production
 * implementation drives Chromium in the renderer sidecar (the official
 * Playwright image running `playwright run-server`) over a WebSocket, so the
 * engine image carries only `playwright-core` and no browser. Client and
 * server versions must match exactly (playwright-core 1.65.2).
 */
export interface Renderer {
	/** Rendered HTML after scripts ran, or null when the page could not be rendered. */
	render(url: string, opts: { userAgent: string; timeoutMs?: number }): Promise<{ html: string; finalUrl: string } | null>;
	close(): Promise<void>;
}

type Browser = import("playwright-core").Browser;

export function createPlaywrightRenderer(opts: {
	wsEndpoint: string;
	/** Tunnel the browser's requests for these hosts through this process (tests: "<loopback>"). Never set in production. */
	exposeNetwork?: string;
	connectTimeoutMs?: number;
	log?: (message: string, data?: Record<string, unknown>) => void;
}): Renderer {
	let browser: Promise<Browser> | null = null;
	const connect = () =>
		(browser ??= import("playwright-core").then(({ chromium }) =>
			chromium.connect(opts.wsEndpoint, { timeout: opts.connectTimeoutMs ?? 10_000, ...(opts.exposeNetwork ? { exposeNetwork: opts.exposeNetwork } : {}) }),
		));

	return {
		async render(url, r) {
			let b: Browser;
			try {
				b = await connect();
			} catch (e) {
				browser = null;
				opts.log?.("renderer unavailable", { error: (e as Error).message });
				return null;
			}
			const context = await b.newContext({ userAgent: r.userAgent, javaScriptEnabled: true, serviceWorkers: "block" });
			try {
				const page = await context.newPage();
				// Text is all we need: skip heavy resources.
				await page.route("**/*", (route) =>
					["image", "media", "font"].includes(route.request().resourceType()) ? route.abort() : route.continue(),
				);
				const timeout = r.timeoutMs ?? 20_000;
				await page.goto(url, { waitUntil: "load", timeout });
				// SPAs fetch content after load; wait for the network to settle, but not forever.
				await page.waitForLoadState("networkidle", { timeout: Math.min(8_000, timeout) }).catch(() => {});
				return { html: await page.content(), finalUrl: page.url() };
			} catch (e) {
				opts.log?.("render failed", { url, error: (e as Error).message });
				return null;
			} finally {
				await context.close().catch(() => {});
			}
		},
		async close() {
			const b = browser;
			browser = null;
			if (b) await (await b.catch(() => null))?.close().catch(() => {});
		},
	};
}
