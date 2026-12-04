# M0 EmDash spike

Local stack for issue #3: Postgres, two EmDash sites (stores), the engine edge
(Caddy) and a stand-in client proxy with the `/blog` rewrite. Results and the
go / no-go are in `docs/m0-findings.md`.

```sh
pnpm spike:up        # creates a git-ignored .env, builds the site image if missing, waits until healthy
pnpm test:e2e        # public HTTP seam test (checks 2-7); bootstraps users and tokens each run
pnpm spike:down      # stop; `pnpm spike:down -v` also deletes the database volume
```

`SPIKE_REBUILD=1 pnpm spike:up` rebuilds the image. `SPIKE_CONTAINER_CLI=docker`
uses Docker instead of Podman.

## Request flow

```
reader -> client-a.example/blog/x  (client proxy, host port 18081)
       -> engine edge :8000 /s/a/blog/x        (Caddy strips /s/a)
       -> site-a EmDash /blog/x                (Astro base "/blog")

engine -> engine edge :8001 /s/a/_emdash/api/... (host port 18088, internal only)
       -> site-a EmDash /_emdash/api/...
```

| Host port (127.0.0.1) | What |
|---|---|
| 18081 | client-a.example (client proxy) |
| 18082 | client-b.example (client proxy) |
| 18088 | engine-internal listener: site APIs as `/s/{site}/_emdash/*` |
| 15432 | Postgres (bootstrap only) |

## Files

- `compose.yaml`: the stack. Every service has a `mem_limit`; images are pinned by exact tag.
- `site/`: the one EmDash site image (Astro 7, Node adapter). Its own pnpm root and lockfile.
  The site is chosen at runtime by `PG*` env vars (database) and `EMDASH_SITE_URL` (public origin).
- `site/seed/seed.json`: the posts collection (title, answer, Portable Text body, FAQ repeater, `seo` support).
- `caddy/engine.Caddyfile`, `caddy/client.Caddyfile`: the edge and the client stand-in.
- `postgres/init-sites.sh`: one database and one owning role per site; no cross-site `CONNECT`.

`site/src/pages/spike-debug/request.ts` echoes the request host headers when
`SPIKE_DEBUG_ECHO=1` (set in compose). It is the test's proof that forged headers
reach the renderer. Never enable it outside the spike.
