# M0 findings: EmDash spike (go / no-go)

Issue #3 · Run 2026-12-04 on a Linux box with rootless Podman 6.1.3 and Docker Compose v5.8.1 · EmDash `emdash@1.7.0` (tag commit `f01edae9d63e`)

## Verdict

**Go for EmDash**, with the owner decisions listed below. All eight checks pass. Checks 3 and 4 need our own theme code (planned in the spec anyway). Checks 6 and 7 need Author tokens minted outside EmDash's API (by SQL), because EmDash's token API only mints tokens for the calling Admin (emdash#2358). Payload is not needed.

## How to reproduce

```sh
pnpm install
pnpm spike:up      # creates infra/spike/.env (git-ignored, random local passwords), builds the image if missing, waits for health
pnpm test:e2e      # 23 tests at the public HTTP seam
pnpm spike:down -v
```

Repeatability: two cycles of `spike:down -v` → `spike:up` → `test:e2e` twice. The second cycle also deleted `.env` and rebuilt the image through `spike:up` (`SPIKE_REBUILD=1`). Result: `Tests 23 passed (23)` on all four runs.

Test file: `tests/e2e/m0-emdash-spike.e2e.test.ts`. Tests run on Node 22.23.5, which pnpm 11 pins through `devEngines.runtime` in `package.json` (`pnpm exec node --version` → `v22.23.5`; the host's own Node is 26).

## What was built

| Piece | Where | Notes |
|---|---|---|
| Stack | `infra/spike/compose.yaml` | Postgres 18.7, site A, site B, engine edge (Caddy 2.11.9), client proxy (Caddy 2.11.9). Images pinned by exact tag. Each service has a `mem_limit`. |
| Site image | `infra/spike/site/` | One image for both sites: Astro 7.4.14, `@astrojs/node` standalone, `emdash` 1.7.0, `node:22.23.5-slim`. The site is chosen at runtime by env vars. |
| Seed | `infra/spike/site/seed/seed.json` | `posts` collection: title, summary (the answer), Portable Text body, FAQ repeater; `supports` includes `seo`; `urlPattern` `/{slug}`. |
| Theme | `infra/spike/site/src/` | A bare reader theme: index, post page, 404. All public URLs come from `EMDASH_SITE_URL` plus the base (`src/lib/site.ts`). |
| Edge | `infra/spike/caddy/engine.Caddyfile` | `:8000` public: only `/s/{site}/blog*`, with `/s/{site}` stripped. `/s/*/blog/_emdash*` returns 404 (case-insensitive). `:8001` internal: `/s/{site}/_emdash/*` → the site API. |
| Client stand-in | `infra/spike/caddy/client.Caddyfile` | One listener per client domain (host ports 18081 and 18082). One rewrite, `/blog/*` → `engine /s/{site}/blog/*`. It trusts and forwards any `Host` and `X-Forwarded-*` (worst case). |
| Bootstrap | `tests/e2e/bootstrap.ts`, `global-setup.ts` | Runs on each test run. It writes users, tokens and settings into each site's own database by SQL (see check 6). Tokens are kept in memory only and never written to disk. |

Request flow: `client-a.example/blog/x` → client proxy → engine edge `/s/a/blog/x` → strip `/s/a` → site A EmDash `/blog/x` (Astro `base: "/blog"`). The engine reaches the site API at `engine-internal/s/a/_emdash/api/...` → strip → `/_emdash/api/...`.

## Results per check

| # | Check | Result | Evidence | Notes |
|---|---|---|---|---|
| 1 | Runs without Cloudflare: Node + Postgres, two sites, two databases on one server | **Pass** | The stack comes up healthy (`spike:up`). Site logs show `Auto-seeded default collections`. Each database has 98 rows in `_emdash_migrations`. `site_a` connecting to `site_b` fails: `FATAL: permission denied for database "site_b"`. In the built `dist/`, the database descriptor is `"config": {}` (`dist/server/chunks/config_*.mjs`), and a grep of `dist/` for either site's password finds nothing. | One build serves both sites: `postgres({})` makes node-postgres read `PGHOST`, `PGUSER`, `PGPASSWORD` and `PGDATABASE` at runtime (`packages/core/src/db/postgres.ts:38-50` passes `undefined` for every unset field). The first request applies migrations and the seed (`packages/core/src/emdash-runtime.ts:2754`). |
| 2 | Serves under a path behind the rewrite | **Pass** | Tests under `check 2`. The post page returns 200 HTML through the client proxy. Every root-relative `href` and `src` starts with `/blog/`, and each one loads (200): the built CSS `/blog/_astro/*.css` (served as `text/css`) and `/blog/favicon.svg`. The index links `/blog/{slug}`. An unknown slug returns 404. Each site's posts appear only on its own client domain. | Base `/blog` is the site profile path, so links and assets work on the client domain unchanged. EmDash also serves **every route without the base**: inside the container `/`, `/_emdash/api/health` and `/_emdash/admin` all return 200, and so do `/blog/_emdash/api/health` and `/blog/_emdash/admin`. The edge must therefore block `/s/*/blog/_emdash*`; see check 7. |
| 3 | Canonical URL from site config; a forged `X-Forwarded-Host` does not change it | **Pass** (theme code) | Tests under `check 3`. Canonical and `og:url` are `https://client-a.example/blog/{slug}`, both normally and with forged `X-Forwarded-Host: evil.example` and `Host: evil.example`. A control test proves the forged values reach the renderer: the spike-only echo route reports `host` = `evil.example` and `x-forwarded-host` = `evil.example`. Site B prints `https://client-b.example/...`. | Under the Node standalone adapter, `Astro.url.origin` was always `http://localhost:4321`, whatever `Host` or `X-Forwarded-Host` said. So the stock blog template's canonical (`Astro.url.origin`, `templates/blog/src/pages/posts/[slug].astro`) cannot be forged, but it is wrong behind any proxy. Our theme takes the origin from `EMDASH_SITE_URL` only. The DB `site:url` setting is kept equal to it. |
| 4 | Custom JSON-LD (Article and FAQPage) | **Pass** (theme code) | Tests under `check 4`. One `application/ld+json` `@graph` holds an `Article` (headline, description, url, mainEntityOfPage, datePublished, publisher) and an `FAQPage` whose `mainEntity` comes from the FAQ repeater. All URLs are on the client domain, including under forged headers. | The theme does not use `<EmDashHead>`. It would add its own `BlogPosting` graph for article pages, and there is no switch to turn that off short of a plugin hook (`packages/core/src/page/seo-contributions.ts:142`). Owner decision 4. |
| 5 | Sitemap lists live posts with client-domain URLs, through the rewrite | **Pass** | Tests under `check 5`. `client/blog/sitemap.xml` is an index pointing to `https://client-a.example/blog/sitemap-posts.xml`, which lists `https://client-a.example/blog/{slug}`. Forged headers change nothing. Site B's sitemap lists only site B's posts. | This is EmDash's built-in sitemap. It honours `base` and takes its origin from DB `site:url`, then `EMDASH_SITE_URL`, then the request (`packages/core/src/api/public-url.ts:152`, `astro/routes/sitemap-[collection].xml.ts:64`). Both config values are set, so the request is never used. The sitemap updates on the next request after publish or unpublish (check 6). It sends `Cache-Control: max-age=3600` for clients and CDNs. The blog index page is not listed (emdash#3426). |
| 6 | Agent write access: create, update and unpublish with an Author-role token | **Pass** | Test `check 6`, all calls with the Author token over REST. `POST /content/posts` → 201 `status: draft`, and the public page returns 404. `PUT /content/posts/{id}` → 200. `POST .../publish` → 200: the page returns 200 with the new title, the canonical is correct and the sitemap lists the URL. `POST .../unpublish` → 200: the page returns 404 and the URL leaves the sitemap. MCP was checked by hand with an Author token through the same internal hop: `initialize`, `tools/list` (`content_*`, …) and `content_list` all worked. | The API is reached only on the engine-internal hop (`127.0.0.1:18088/s/a/_emdash/api/...` → `/_emdash/api/...`), never through a client domain. **The Author token was minted by SQL.** EmDash's `POST /_emdash/api/admin/api-tokens` is admin-only and creates tokens only for the calling Admin (`astro/routes/api/admin/api-tokens/index.ts:51-59`; emdash#2358). The other way, the device flow (`emdash login`), is interactive. See owner decision 1. |
| 7 | Least privilege: the Author token cannot do admin actions; site A's token cannot write to site B | **Pass** | Tests under `check 7`. Author token (scopes `content:*`, `media:*`): `GET/POST /settings`, `GET/POST /schema/collections`, `GET /admin/users`, `GET/POST /admin/api-tokens` and `POST /auth/invite` all return 403 `INSUFFICIENT_SCOPE`; `DELETE /content/posts/{id}/permanent` returns 403 `FORBIDDEN`. The same Author with **every scope** gets 403 `FORBIDDEN` on all of them (`Insufficient permissions` or `Admin privileges required`), so the role check holds on its own. The Author cannot edit, publish or trash an Operator's post (403). Site A's Author and Admin tokens on site B return **401** `INVALID_TOKEN`, through B's own API path, and site B's post is unchanged. Control: the Admin token gets 200 on the admin reads. | Client domains never reach EmDash's admin or API. On the client host, `/_emdash/...` is the client's own app; `/blog/_emdash/...` (and the `_EMDASH` / `BLOG` case variants) return 404 at the edge. `..`, `%2e%2e`, `%2F`, `;` and `%5F` variants never return EmDash content. These were also probed directly against the edge's public listener, and all returned 404. Each site also has its own database role with no `CONNECT` on the other site's database. |
| 8 | Cost to run one idle site | **Pass** (measured) | See below. | One idle site uses about 62 MB of RAM and almost no CPU. The image is large (841 MB). |

### Check 8: cost numbers

| Measure | Value | Method |
|---|---|---|
| Idle memory, one site | **62–64 MB** (cgroup `memory.current` 63.8 MB, anon 60 MB) | A site container without a healthcheck, after warm-up requests, then 60 s with no traffic; `podman stats --no-stream`. |
| Idle CPU, one site | **0.08 % of one core** (22.9 ms of CPU in 30 s) | cgroup `cpu.stat usage_usec`, delta over 30 s, same container. |
| Idle in the compose stack | 68–73 MB, 1.6–1.7 % CPU | Same method on `site-a` and `site-b`. The extra CPU is the compose healthcheck, which starts a `node` process every 5 s. A production healthcheck should be cheaper or less frequent. |
| Cold start, database already migrated | **0.75–0.79 s** from `podman start` to the first 200 on a post page through the client proxy | 3 runs: 789, 746 and 749 ms. |
| Cold start, fresh database | **2.4 s** from `podman run` to the first 200 | The server was listening after 0.98 s. The first request took 1.37 s, of which `Server-Timing rt;dur=1054` was runtime init: 98 migrations plus the seed. The second request took 20 ms. |
| Image size | **841 MB** | `node:22.23.5-slim` base 232 MB + production `node_modules` 565 MB (after `pnpm prune --prod`) + `dist/` 43 MB. Shared by every site; later work could slim it. |
| Image build | 2 min 39 s wall from cold, including base-image pulls; about 44 s when the install layer is cached | `~/dev/heavy podman build --jobs 1`. The Astro build step itself took about 12 s. `/usr/bin/time` reported a 1.5 GB peak RSS for the largest process. |
| Others | Postgres 53 MB idle; each Caddy 13–14 MB | `podman stats`. |

Clean shutdown: node as PID 1 ignored `SIGTERM`, so every stop waited the full 10 s and then sent `SIGKILL`. With `init: true` in compose, a stop takes 0.6 s.

## Deviations from the lead's design, and why

- **None of substance.** Base `/blog`, admin and API only on the internal hop, canonical and sitemap from config, one image with runtime `PG*` env, two databases with owning roles, reserved client names and per-client host ports were all built as designed and work.
- **The edge must block `/s/{site}/blog/_emdash*`.** EmDash serves its admin and API under the base as well as at the root, so the rewrite alone would expose `client-host/blog/_emdash/admin`. The block lives in Caddy, and a test covers it.
- **The forged-`Host` test uses `node:http`.** Node's `fetch` (undici) silently replaces a custom `Host` header, so a `fetch` test would pass without testing anything. All other requests use plain `fetch`.
- **The client proxy forwards `Host` and trusts any `X-Forwarded-*`.** This is deliberate (worst case), so the forged headers really arrive. A spike-only echo route (`/blog/spike-debug/request`, enabled by `SPIKE_DEBUG_ECHO=1`) proves they do.
- **Bootstrap runs in the Vitest global setup, not in a compose service.** Each test run mints new tokens and holds them in memory only, so nothing token-like is ever written to disk. This needs Postgres published on `127.0.0.1:15432`, for the spike only.

## Corrections to the research brief

1. The settings write is `POST /_emdash/api/settings`, not `PUT` (`astro/routes/api/settings.ts:50`).
2. "Does the Node server answer `/_emdash/...` without the base?" was marked unclear. It does, and it answers with the base too. Every page route also works at the root (`/` returns 200).
3. "`Astro.url` is built from the `Host` header" is wrong for this setup: `Astro.url.origin` was `http://localhost:4321` whatever `Host` or `X-Forwarded-Host` said.
4. "A per-site base forces one build per site" does not apply, because every site uses the same base, `/blog`. One build serves both sites, as the lead planned.
5. Confirmed as written: `postgres({})` with runtime `PG*` env; table and column names (`users.role` is an integer, `_emdash_api_tokens`, `options` values stored as JSON text); the token format (`ec_pat_` + base64url of 32 bytes, stored as base64url SHA-256); the scope and role matrix; auto-seed on the first request; `POST /auth/invite` is admin-only.

## Dependencies

Exact pins. Socket's website blocks automated fetches (HTTP 403), so the scores come from Socket's public package API (`firewall-api.socket.dev/purl/...`), fetched 2026-12-04. Scores are out of 1.

| Package | Where | Supply chain | Vulnerability | Quality | Maintenance | License | Alerts |
|---|---|---|---|---|---|---|---|
| emdash@1.7.0 | site | 0.95 | 1 | 0.99 | 0.98 | 1 | none |
| astro@7.4.14 | site | 0.97 | 1 | 0.88 | 0.96 | 1 | none |
| @astrojs/node@11.1.15 | site | 0.99 | 1 | 0.82 | 0.97 | 1 | none |
| @astrojs/react@7.1.9 | site | 0.99 | 1 | 1 | 0.97 | 1 | none |
| react@19.3.1 | site | 1 | 1 | 0.83 | 0.97 | 1 | none |
| react-dom@19.3.1 | site | 0.99 | 1 | 0.92 | 0.97 | 1 | none |
| pg@8.23.1 | site, root (dev) | 0.98 | 1 | 0.99 | 0.84 | 1 | none |
| vitest@5.1.2 | root (dev) | 0.98 | 1 | 0.79 | 0.99 | 1 | none |
| typescript@7.0.2 | root (dev) | 0.99 | 1 | 0.88 | 0.99 | 0.9 | none |
| @types/node@22.20.7 | root (dev) | 1 | 1 | 0.80 | 0.95 | 1 | none |
| @types/pg@8.23.1 | root (dev) | 1 | 1 | 0.72 | 0.84 | 1 | none |

`pnpm audit signatures`: root `95 packages have verified registry signatures`; `infra/spike/site` `540 packages have verified registry signatures`. pnpm 11.29.0 also reported `Lockfile passes supply-chain policies (640 entries)` during the image build. The site install warns about nine deprecated transitive packages, from EmDash's auth stack (`@oslojs/*`, `arctic@3.7.0`, `node-domexception`).

`infra/spike/site` is its own pnpm root, with its own `pnpm-workspace.yaml` and lockfile, so the image build context is that folder alone. Both roots keep `.npmrc` (`save-exact`, `ignore-scripts`) and repeat it as `saveExact` and `ignoreScripts` in `pnpm-workspace.yaml`.

## Owner decisions needed

1. **How the engine gets each site's Author token.** EmDash cannot mint a token for a non-Admin user through its API (emdash#2358). The options are (a) the engine writes the user and token hash into the site's EmDash database by SQL at site setup, as the spike does (it depends on EmDash's table layout, so pin EmDash and keep a contract test); (b) an operator runs the device flow once per site; or (c) use an Admin-owned token with only `content:*` scopes, which narrows by scope but not by role. Recommended: (a), behind the `ContentStore` setup step.
2. **The first Admin is passkey-only.** Production setup cannot be scripted without a browser authenticator, so the spike sets `emdash:setup_complete` and creates the Admin by SQL. Decide whether operators ever use EmDash's own admin UI. If they do, it needs a per-site internal origin: the admin cannot live under the base (emdash#4829, `packages/admin/src/App.tsx:43` hardcodes `/_emdash/admin`) and needs its own passkey origin.
3. **Blocking EmDash's admin and API at the edge.** EmDash serves `/_emdash/*` both under the base and at the root. Production Caddy must keep the `/s/*/blog/_emdash*` 404 and must never route `/s/{site}/_emdash/*` on the public listener. Accept this as the control (it is tested), or ask EmDash for a way to switch off base-prefixed admin routes.
4. **`<EmDashHead>` or our own head tags (M3).** The spike theme writes its own canonical, OG and JSON-LD tags. In exchange, it ignores the SEO-panel overrides and plugin page metadata. Using `<EmDashHead>` safely means building its page context from the config URL (`createPublicPageContext({ url: canonical, siteUrl })`) and accepting, or plugging out, its `BlogPosting` graph.
5. **Media URLs are not under the base.** Uploaded media is served at `/_emdash/api/media/file/...` (emdash#4829), which the client domain cannot reach. The spike used no media. M3 needs storage with a public URL (for example S3-compatible storage with `publicUrl`), or generated images served under `/blog`.
6. **"Unpublish" means back to draft.** EmDash's unpublish returns the post to draft and keeps `publishedAt`, and the public page returns 404 straight away. That fits the spec's one-click unpublish. Noindex would use the SEO panel instead.
7. **Image size (841 MB) and healthcheck cost.** Fine for one VPS, but every site shares the image and the runtime stays at about 62 MB. Decide whether slimming the image matters before M5.

## Payload

Not needed: no check failed. If a later finding blocks EmDash, Payload would need the same pieces behind `ContentStore`: its own Postgres database per site (or one database with tenant-scoped collections), a Next.js or Astro reader serving `/blog` with canonical and JSON-LD from config, a sitemap route, and per-site API keys tied to a role-limited user. Payload's access control would have to implement the Author role (own posts only) itself.
