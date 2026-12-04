# Local MVP stack (aeo-mvp)

The whole engine on one machine, for demos: the admin API and worker, Postgres, Redis, the engine edge, one EmDash container per site, and a stand-in for each client's website with the one `/blog` rewrite. `http://127.0.0.1:18310/blog` stands in for `https://bemeapp.ai/blog`.

```sh
pnpm install
pnpm mvp:up          # .env with fresh secrets (first run), builds images if missing or stale,
                     # starts everything, waits for health, migrates, creates the operator
pnpm demo:assets     # optional, once: BeMe's public logo and fonts for the stand-in
pnpm mvp:seed-beme   # through the admin API: creates BeMe (bemeapp.ai, /blog, its theme and CTAs), provisions it,
                     # connects LOCAL_REPO_DIR as its repo, queues crawl → code-read → brand-pack; leaves it paused
pnpm mvp:status      # containers, sites, store status, URLs
pnpm mvp:down        # stop; data volumes stay (`pnpm mvp:down -v` deletes them and resets the site registry)
```

`MVP_REBUILD=1 pnpm mvp:up` forces image rebuilds. `MVP_CONTAINER_CLI=docker` uses Docker instead of Podman. Builds run through `~/dev/heavy` when it exists.

The worker calls Claude with `ANTHROPIC_API_KEY` from the environment of the command that starts it; the key is never written into `.env`:

```sh
ANTHROPIC_API_KEY=… pnpm mvp:up     # or set it in your shell first
```

## Signing in

`pnpm mvp:up` creates the operator `operator@kdi.local` once and prints its `otpauth://` URI (scan it into an authenticator app). `pnpm mvp:otpauth` prints it again (a secret: your own screen only). `pnpm mvp:code` prints the current 6-digit code (local only).

- `http://127.0.0.1:18300/`: the admin and API, email + code.
- One-click dev login: `pnpm mvp:admin` starts a second API on `127.0.0.1:18301` with `ADMIN_DEV_LOGIN=1` (dev login needs a 127.0.0.1 bind, so it is off inside the container); it builds `apps/admin/dist` first if the checkout has none. Open `http://127.0.0.1:18301/`.

## Port map (127.0.0.1 only)

| Port | What |
|---|---|
| 18300 | engine-api: admin UI + API (`/api/health`) |
| 18301 | `pnpm mvp:admin`: a host API with one-click dev login (only while it runs) |
| 18302 | engine edge, public: `/s/{site}/blog*` (`/s/*/blog/_emdash*` is 404) |
| 18303 | engine edge, internal: `/s/{site}/_emdash/*` (site APIs; the engine and host tools only) |
| 18304 | Postgres 17 + pgvector: `aeo` (engine) and one `site_<slug>` database per site |
| 18305 | Redis (queues and schedules) |
| 18306 | knowledge renderer (Playwright), once merged (see the marked spot in `compose.yaml`) |
| 18310 | BeMe stand-in: `/blog*` → engine; `/robots.txt`; BeMe's logo and fonts if fetched; anything else a placeholder |
| 18311–18329 | the next provisioned sites' stand-ins, in provisioning order |

Request flow: `bemeapp.ai/blog/x` (`127.0.0.1:18310/blog/x`) → client stand-in → engine edge `/s/bemeapp-ai/blog/x` → strip `/s/bemeapp-ai` → `site-bemeapp-ai:4321/blog/x`. The engine's worker writes through `engine-edge:8001/s/bemeapp-ai/_emdash/api/...` with BeMe's Author token.

## How the files fit

- `compose.yaml` is an overlay on `infra/dev/compose.yaml` (`-f` both; project `aeo-mvp`), so the engine services, Postgres and Redis are defined once. It moves their ports into this stack's range and adds the engine edge and the client stand-in. `scripts/lib.sh` has the exact `compose` command.
- `caddy/engine.Caddyfile` routes by pattern (`/s/{site}/…` → `site-{site}`), so a new site needs no edge change.
- `templates/site-service.yaml` is the per-site EmDash service. `pnpm site:provision` renders it, with the client stand-in listener, into `.runtime/` (git-ignored: `sites.json` registry with each site database's password, `sites.compose.yaml`, `client.Caddyfile`, `client-assets/<slug>/`).

## Adding a site (no code change)

1. Create the site in the admin (or `POST /api/sites`) with its domain, path `/blog`, theme, CTAs and allowed domains. It starts paused.
2. `pnpm site:provision <domain>` (or the site id or slug). It:
   1. creates the site's EmDash database and owning role (no other role can connect to it, and no site role can connect to the engine's database);
   2. writes the site's service into `.runtime/sites.compose.yaml` from the template;
   3. adds the client stand-in listener (next free port from 18311; `--port` to choose);
   4. starts the container and waits for health (the first request runs EmDash's migrations and the posts schema);
   5. mints the engine's Author user and token by SQL in the site's database (EmDash mints tokens only for the calling Admin, emdash#2358) and stores the token in the engine's encrypted per-site secrets (`emdash-author-token`); the raw token never touches disk;
   6. sets the profile's `store.baseUrl` to `http://engine-edge:8001/s/<slug>` and `store.viewBaseUrl` to the stand-in (`http://127.0.0.1:<port>`, where the admin's "View on site" opens), and checks the token works.

   It is idempotent: running it again re-renders, restarts if needed and rotates the token.
3. `pnpm site:deprovision <site>` removes the container, stand-in and token and clears `store.baseUrl`; the database stays unless `--purge`.

`GET /api/sites/:id/store/status` reports `connected`, `not_provisioned` or `unreachable` for the admin.

## Live theme

Each site container gets its profile twice: `SITE_PROFILE_JSON` at provisioning (the fallback) and `SITE_PROFILE_URL` = `http://engine-api:18100/internal/sites/<id>/site-profile` with its own `SITE_PROFILE_TOKEN` (an HMAC of the site id under `ENGINE_INTERNAL_KEY`). The site re-reads it every 5 seconds here (`SITE_PROFILE_TTL_SECONDS`), so a colour edit in the admin shows on the blog within seconds. A theme the blog could not render (contrast below WCAG AA, stray font faces) is refused by the API with 400.

## BeMe's code (code-read)

Set `LOCAL_REPO_DIR=/path/to/beme-core` in `infra/mvp/.env` (any read-only checkout), then `pnpm mvp:up` again. The worker mounts it read-only at `/repos/site`; `pnpm mvp:seed-beme` connects it as BeMe's `local` repository. Development only: the engine refuses local repositories when `NODE_ENV=production`.

## Tests


```sh
pnpm test:mvp        # tests/e2e/mvp.e2e.test.ts: the worker runs on the fixture model for the test
                     # (MODEL_PORT=fixture), then is recreated as before
EMDASH_CONTRACT=1 EMDASH_CONTRACT_STACK=mvp pnpm --filter engine test test/emdash-store.test.ts
                     # the store contract suite against this stack's site image
```

The e2e test publishes one post to BeMe and unpublishes it, so BeMe's engine records keep one unpublished post per run. It resumes BeMe and raises its daily cap by one for the run, then puts both back.

`MODEL_PORT=fixture` is refused when `NODE_ENV=production`.

## Live smoke (real Claude, cost-capped)

```sh
ANTHROPIC_API_KEY=… pnpm mvp:up && ANTHROPIC_API_KEY=… pnpm mvp:seed-beme
pnpm exec node infra/mvp/scripts/live-smoke.ts --out ~/dev/tmp/mvp-integration --cap 3
```

Through the admin API: waits for onboarding, adds ten operator facts from bemeapp.ai's public pages, runs a small research pass, approves the best candidate, resumes BeMe, runs `write`, and reports each gate, the URL, canonical and JSON-LD, the spend and a 1440-wide screenshot (host Chrome, `CHROME_PATH` to override). BeMe is paused again at the end; the run stops once spend passes the cap.
