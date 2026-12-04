# Site hookup (level B: one path rewrite)

A client site shows the engine's posts under its own domain with one rewrite: every request for the site path (`/blog`, `/blog/*`) is proxied to the engine's edge at `/s/{site}/blog/*`. Nothing else on the client site changes, and new posts never need a commit, build or deploy on the client side.

In the snippets below:

- `https://engine.example` stands for the engine's public edge host (set per deployment; not in this repo).
- `{site}` is the site's key in the engine (for example `beme`).
- `/blog` is the site profile's `path`.

The engine's pages are fully server-rendered (no client-side JavaScript), with the canonical URL, JSON-LD and sitemap on the client's domain. Those URLs come from the site profile, never from request headers, so it does not matter which `Host` or `X-Forwarded-Host` the client's proxy sends. EmDash's admin and API are never reachable through the rewrite: the edge returns 404 for `/s/*/blog/_emdash*`.

## BeMe

bemeapp.ai is served by **Vercel** (response headers on 4 December 2026: `server: Vercel`, `x-vercel-cache: HIT`, `x-vercel-id: sin1::…`). It is a Vite single-page app, so its `vercel.json` most likely ends with a catch-all rewrite to `index.html`. The blog rule must come **before** that catch-all, and BeMe's current client-side `/blog` route ("Coming soon") is then no longer reached. The change ships through beme-core's own PR and promotion flow (spec, "BeMe as first site"), together with the `/insights/*` → `/blog/*` 301.

## Vercel (`vercel.json`)

Rewrites run in order; put the blog rules first.

```json
{
  "rewrites": [
    { "source": "/blog", "destination": "https://engine.example/s/{site}/blog" },
    { "source": "/blog/:path*", "destination": "https://engine.example/s/{site}/blog/:path*" },
    { "source": "/(.*)", "destination": "/index.html" }
  ]
}
```

The last line is the existing SPA catch-all, shown only for order. A rewrite to an external URL is a proxy: the reader stays on the client's domain.

## Next.js (`next.config.js`)

Use `beforeFiles` so the rewrite wins over any page or route named `blog` (remove the app's own blog route if it has one).

```js
/** @type {import('next').NextConfig} */
const nextConfig = {
  async rewrites() {
    return {
      beforeFiles: [
        { source: "/blog", destination: "https://engine.example/s/{site}/blog" },
        { source: "/blog/:path*", destination: "https://engine.example/s/{site}/blog/:path*" },
      ],
    };
  },
};

module.exports = nextConfig;
```

On Vercel, a `vercel.json` rewrite (above) works for Next.js too; use one of the two, not both.

## Netlify (`_redirects`)

Status `200` makes it a proxy rewrite; `!` forces it even if a file exists at that path. Keep it above any SPA fallback.

```
/blog       https://engine.example/s/{site}/blog          200!
/blog/*     https://engine.example/s/{site}/blog/:splat   200!
/*          /index.html                                   200
```

## Nginx

```nginx
location = /blog {
    proxy_pass https://engine.example/s/{site}/blog;
    proxy_set_header Host engine.example;
    proxy_set_header X-Forwarded-Host $host;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_ssl_server_name on;
}

location /blog/ {
    # The URI on proxy_pass replaces the matched /blog/ prefix.
    proxy_pass https://engine.example/s/{site}/blog/;
    proxy_set_header Host engine.example;
    proxy_set_header X-Forwarded-Host $host;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_ssl_server_name on;
}
```

## Cloudflare (Worker on the client's zone)

Add a Worker route `client.example/blog*` with this Worker. The path check keeps `/blogroll` and similar paths on the client's origin.

```js
export default {
  async fetch(request) {
    const url = new URL(request.url);
    if (url.pathname === "/blog" || url.pathname.startsWith("/blog/")) {
      const target = new URL(`/s/{site}${url.pathname}${url.search}`, "https://engine.example");
      return fetch(new Request(target, request));
    }
    return fetch(request);
  },
};
```

## robots.txt and sitemap

Add these lines to the client's existing `robots.txt` (served by the client, at the domain root). They allow search engines and AI crawlers into the blog and point them at its sitemap. Leave the client's other rules as they are; a crawler follows only the most specific `User-agent` group that names it, so each named group repeats the `Allow`.

```
User-agent: *
Allow: /blog/

User-agent: GPTBot
Allow: /blog/

User-agent: OAI-SearchBot
Allow: /blog/

User-agent: ChatGPT-User
Allow: /blog/

User-agent: ClaudeBot
Allow: /blog/

User-agent: Claude-SearchBot
Allow: /blog/

User-agent: Claude-User
Allow: /blog/

User-agent: PerplexityBot
Allow: /blog/

User-agent: Perplexity-User
Allow: /blog/

User-agent: Google-Extended
Allow: /blog/

Sitemap: https://client.example/blog/sitemap.xml
```

If the client already has a group for one of these agents (for example `User-agent: GPTBot` with `Disallow: /`), add `Allow: /blog/` inside that group instead of a second group.

The blog's sitemap is EmDash's built-in one, served through the same rewrite: `/blog/sitemap.xml` is an index pointing to `/blog/sitemap-posts.xml`, which lists every live post on the client domain. It updates on the next request after a publish or unpublish and sends `Cache-Control: max-age=3600`. If the client submits sitemaps in Search Console, add `https://client.example/blog/sitemap.xml` there too.

## Verify the hookup

```sh
curl -sI https://client.example/blog/                      # 200, text/html
curl -s  https://client.example/blog/ | grep canonical     # https://client.example/blog/
curl -s  https://client.example/blog/sitemap.xml           # <loc>https://client.example/blog/sitemap-posts.xml</loc>
curl -sI https://client.example/blog/_emdash/admin         # 404 (blocked at the engine edge)
curl -s  https://client.example/robots.txt | grep -A1 GPTBot
```

The local demo (`infra/demo/`) runs a stand-in for bemeapp.ai with exactly this one rewrite; its `robots.txt` is `infra/demo/client/robots-beme.txt`.
