# Engine dependencies

Exact pins only; `.npmrc` keeps `save-exact=true` and `ignore-scripts=true`. pnpm's release-age gate stayed on: `@anthropic-ai/sdk` is pinned to 1.16.0 because 1.17.0 was under a day old.

`pnpm audit signatures` (2026-12-04): 221 packages, all with verified registry signatures.

## socket.dev

socket.dev's website blocks automated fetches (HTTP 403), so scores come from Socket's public package API (`firewall-api.socket.dev/purl/...`), fetched 2026-12-04. Scores are out of 1.

| Package | Version | Why | socket.dev |
|---|---|---|---|
| hono | 4.13.23 | HTTP routing for the API | overall 0.95, no high/critical alerts |
| @hono/node-server | 2.1.11 | Run Hono on Node | overall 0.94, no high/critical alerts |
| zod | 4.6.7 | Schemas (contracts, config, model output) | overall 0.91, no high/critical alerts |
| drizzle-orm | 0.45.4 | Typed SQL, migrations runner | overall 0.88, no high/critical alerts |
| drizzle-kit (dev) | 0.31.11 | Generates SQL migrations | overall 0.95, no high/critical alerts |
| pg | 8.23.1 | Postgres driver (already in the root project) | overall 0.84, no high/critical alerts |
| bullmq | 6.7.11 | Queues, retries, job schedulers | overall 0.92, no high/critical alerts |
| ioredis | 6.1.1 | Redis client for BullMQ | overall 0.93, no high/critical alerts |
| @anthropic-ai/sdk | 1.16.0 | Claude API (model router port) | overall 0.82, no high/critical alerts |
| otplib | 13.6.0 | Operator TOTP (uses audited @noble/hashes and @scure/base) | overall 0.85, no high/critical alerts |
| vitest (dev) | 5.1.2 | Tests (same version as the root project) | overall 0.79, no high/critical alerts |
| typescript (dev) | 7.0.2 | Typecheck (same version as the root project) | overall 0.88, no high/critical alerts |
| @types/node, @types/pg (dev) | 22.20.7, 8.23.1 | Types | type-only, not scored |

Notes:

- `drizzle-kit` pulls `esbuild`, `tsx` and the deprecated `@esbuild-kit/*` loaders. It is a dev-only tool for `db:generate` and is not in the engine image (`pnpm install --prod`).
- `bullmq` 6 lists `ioredis`, `redis` and `pg` as optional peers; only `ioredis` is installed.
- No runtime TypeScript loader: Node 22 runs the `.ts` sources directly (type stripping), so `tsx` is not a runtime dependency.
