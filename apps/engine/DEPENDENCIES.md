# Engine dependencies

Exact pins only; `.npmrc` keeps `save-exact=true` and `ignore-scripts=true`. pnpm's release-age gate stayed on: `@anthropic-ai/sdk` is pinned to 1.16.0 because 1.17.0 was under a day old.

`pnpm audit signatures` (2026-12-04): 221 packages, all with verified registry signatures. After the knowledge module's additions: 295 packages, all verified.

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
| @huggingface/transformers | 4.3.2 | Local embeddings (bge-small-en-v1.5) for knowledge retrieval | overall 0.95, no alerts |
| ↳ onnxruntime-node | 1.30.0 | ONNX runtime for the embedder (prebuilt binaries ship in the package) | overall 0.88, no alerts |
| ↳ onnxruntime-web | 1.31.0-dev.20260914-8d85527a0 | Pulled in by transformers (browser runtime, unused in Node) | overall 0.94, no alerts |
| ↳ sharp | 0.35.6 | Pulled in by transformers (image pipelines, unused) | overall 0.93, no alerts |
| ↳ @huggingface/tokenizers, @huggingface/jinja | 0.2.0, 0.5.13 | Tokenizer and chat templates | overall 0.87 and 0.94, no alerts |
| playwright-core | 1.65.2 | Client for the renderer sidecar (JS-rendered pages); no browser in the engine image | overall 0.79, no alerts |
| node-html-parser | 9.0.10 | Parse crawled HTML into readable text (never executed) | overall 0.93, no alerts |

Notes:

- `drizzle-kit` pulls `esbuild`, `tsx` and the deprecated `@esbuild-kit/*` loaders. It is a dev-only tool for `db:generate` and is not in the engine image (`pnpm install --prod`).
- `bullmq` 6 lists `ioredis`, `redis` and `pg` as optional peers; only `ioredis` is installed.
- No runtime TypeScript loader: Node 22 runs the `.ts` sources directly (type stripping), so `tsx` is not a runtime dependency.
- The embedder installs with `ignore-scripts=true`: `onnxruntime-node`'s postinstall only fetches optional CUDA binaries, and the CPU binaries are in the package. `sharp` uses prebuilt `@img/sharp-*` packages. The engine image deletes the macOS and Windows onnxruntime binaries (about 220 MB). Model weights (about 34 MB) are not in the image: they download from Hugging Face on first use into `EMBEDDINGS_CACHE_DIR` (default `~/.cache/aeo-engine/models`; `/models`, a named volume, in the dev compose stack).
- `playwright-core` must match the renderer sidecar's server version exactly (`mcr.microsoft.com/playwright:v1.65.2-noble` running `playwright@1.65.2 run-server`). Upgrade both together.

## Admin UI (apps/admin)

Checked on socket.dev 2026-12-04 (firewall API); `pnpm audit signatures` verified all registry signatures.

| Package | Version | Why | socket.dev |
|---|---|---|---|
| react, react-dom | 19.3.1 | UI runtime | overall 0.83 and 0.92, no alerts |
| @tanstack/react-query | 5.108.4 | Server state, optimistic updates | overall 0.91, no alerts |
| react-router | 8.5.3 | Routes | overall 0.78, no alerts |
| @base-ui/react | 1.9.0 | Unstyled accessible primitives (menu, dialog, select, switch, toggle group, OTP field, toast). The brief named `@base-ui-components/react`, which is deprecated and renamed to this package | overall 0.71 (supply chain 0.71), no alerts |
| zod | 4.6.7 | Same version as `@aeo/contracts`; response validation | as above |
| vite (dev) | 8.4.1 | Dev server and build | overall 0.82, no alerts |
| @vitejs/plugin-react (dev) | 6.3.1 | JSX transform | overall 0.96, no alerts |
| @types/react, @types/react-dom (dev) | 19.3.3, 19.3.0 | Types | overall 0.78 and 0.74, no alerts |

Inter Variable 4.1 (`apps/admin/public/fonts/InterVariable.woff2`) is self-hosted from the official rsms/inter release under the SIL Open Font License; the licence sits next to it.
