# aeo-seo-agentic

KDI's internal engine for SEO and AEO. It learns a client site (its pages, its code read-only, and the operator's notes), researches the questions people ask, lets an operator approve topics, then writes posts, checks each one with five gates and publishes it on the client's own domain under `/blog`. The client adds one rewrite once; new posts never need a client commit or deploy. Pages are fully server-rendered for search engines and AI crawlers.

BeMe (bemeapp.ai) is the first site. A second client is site-profile data plus one provisioning command, not code.

## What is in the repo

- `apps/engine`: the API and the job worker (knowledge, research, approval, writing, the five gates, publishing), TypeScript on Node 22, Postgres with pgvector, Redis.
- `apps/admin`: the operator's admin UI, served by the engine.
- `apps/site`: the reader theme, one EmDash instance per site.
- `packages/contracts`: the schemas shared by the engine and the admin.
- `infra/mvp`: the whole stack on one machine with Podman or Docker Compose.

## Run the demo

```sh
pnpm install
pnpm mvp:up                 # builds, starts and migrates; ANTHROPIC_API_KEY from the root .env
pnpm mvp:seed-beme          # first run only: BeMe, its blog and its onboarding
```

Then open the admin at http://127.0.0.1:18300/ (email `operator@kdi.local`, code from `pnpm mvp:code`) and the blog stand-in at http://127.0.0.1:18310/blog/. The click path, timings and talking points are in `docs/demo.md`.

## Docs

- `docs/demo.md`: the demo script, costs, fallback and reset.
- `docs/spec.md`: glossary, decisions, gates, seams and milestones (start here for any change).
- `docs/overview.md`: background and why each decision was made.
- `docs/design.md`: the rules for any UI work.
- `infra/mvp/README.md`: the local stack, ports, provisioning a site and signing in.
- `apps/site/HOOKUP.md`: the one-time rewrite for Vercel, Next.js, Netlify, Nginx and Cloudflare.
- `apps/engine/TESTING.md`: how the engine is tested.
