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

`.env` holds `POSTGRES_PASSWORD`, `ENGINE_MASTER_KEYS` and (optionally) `ANTHROPIC_API_KEY` for the worker. Never commit it.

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
