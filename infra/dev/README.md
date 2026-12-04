# Local engine stack (aeo-dev)

```sh
pnpm dev:up        # creates infra/dev/.env (git-ignored) on first run, builds, starts, checks health
pnpm dev:down      # stops it; data volumes stay (pass -v to remove them)
```

| Port (127.0.0.1) | Service |
|---|---|
| 18100 | engine-api (`/api/health`) |
| 18101 | Postgres 17 + pgvector, database `aeo` |
| 18102 | Redis |
| 18120 | renderer (Playwright server for JS-rendered pages, `ws://127.0.0.1:18120/`) |

`.env` holds `POSTGRES_PASSWORD`, `ENGINE_MASTER_KEYS` and (optionally) `ANTHROPIC_API_KEY` for the worker. Never commit it.

## Knowledge (crawl, code reader, embeddings)

- The worker renders JS-only pages through the `renderer` service (official Playwright image, `mem_limit` 1g, on its own network with internet access but no route to Postgres or Redis).
- The local embedding model downloads on first use (about 34 MB) into the `models` volume. The worker's `mem_limit` is 1g: it idles near 130 MB and peaks at about 750 MB while embedding.
- To code-read a local checkout (dev only; refused when `NODE_ENV=production`), add `LOCAL_REPO_DIR="/abs/path/to/checkout"` to `.env`. The worker mounts it read-only at `/repos/site`, so connect the site with `PUT /api/sites/:id/knowledge/repo` and `{"provider":"local","path":"/repos/site"}`. On Fedora the worker runs with `label=disable` so SELinux lets it read the checkout without relabelling your files.
- Tests: `test/knowledge-crawl.test.ts` renders a JS-only fixture page when the renderer is reachable at `RENDERER_WS_URL` (default `ws://127.0.0.1:18120/`) and skips that one test otherwise.

## First operator

```sh
eval "$(sh infra/dev/scripts/host-env.sh)"            # DATABASE_URL, REDIS_URL, ENGINE_MASTER_KEYS for the host
pnpm --filter engine operator:create you@kdi.example  # prints an otpauth:// URI for your authenticator app
pnpm --filter engine operator:code you@kdi.example    # local only: prints the current code
```

## One-click dev login

Dev login needs the API bound to 127.0.0.1, so it is off inside the container. Run a second API on the host for demos:

```sh
eval "$(sh infra/dev/scripts/host-env.sh)"
cd apps/engine && ADMIN_DEV_LOGIN=1 API_PORT=18103 node src/main.ts api
```

## Master key rotation

1. `pnpm --filter engine keys:generate` and add the key as the next version in `ENGINE_MASTER_KEYS`.
2. Restart, then `pnpm --filter engine secrets:rotate`.
3. Remove the old version once the command reports every secret re-wrapped.

The test stack is a separate project (`infra/dev/compose.test.yaml`, project `aeo-test`, ports 18110 and 18111).
