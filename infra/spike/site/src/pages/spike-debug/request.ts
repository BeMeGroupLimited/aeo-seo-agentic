// Spike-only negative control, off unless SPIKE_DEBUG_ECHO=1. It reports what the
// renderer sees of the request (Astro.url origin and forwarded headers), so the
// e2e test can prove forged Host / X-Forwarded-Host values really reach EmDash
// while the canonical, JSON-LD and sitemap stay on the configured origin.
import type { APIRoute } from "astro";

export const GET: APIRoute = ({ url, request }) => {
	if (process.env.SPIKE_DEBUG_ECHO !== "1") {
		return new Response("Not found", { status: 404 });
	}
	return Response.json({
		astroUrlOrigin: url.origin,
		host: request.headers.get("host"),
		xForwardedHost: request.headers.get("x-forwarded-host"),
	});
};
