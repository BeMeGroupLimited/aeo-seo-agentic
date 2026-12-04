# Demo sites (local MVP demo)

BeMe's blog as it will appear at `bemeapp.ai/blog`, simulated locally, plus a second site from the same image. Postgres, the engine edge (Caddy), a stand-in for bemeapp.ai with the one `/blog` rewrite, and two EmDash sites built from `apps/site`.

```sh
pnpm install
pnpm demo:assets   # once: copies BeMe's public logo and fonts into .runtime/ (git-ignored)
pnpm demo:up       # creates .env (git-ignored, random local passwords), builds the image if missing, waits for health
pnpm demo:seed     # publishes one sample post per template through the REST API with an Author token
open http://127.0.0.1:18200/blog/
pnpm test:demo     # the reader theme e2e test (seeds the posts itself)
pnpm demo:down     # stop; `pnpm demo:down -v` also deletes the database volume
```

`DEMO_REBUILD=1 pnpm demo:up` rebuilds the image after a change in `apps/site`. `DEMO_CONTAINER_CLI=docker` uses Docker instead of Podman.

| Host port (127.0.0.1) | What |
|---|---|
| 18200 | bemeapp.ai stand-in: `/blog*` → engine; `/brand/*`, `/fonts/*`, `/robots.txt` as BeMe serves them; anything else a placeholder |
| 18201 | client-b.example stand-in |
| 18210 | engine-internal: site APIs as `/s/{site}/_emdash/*` |
| 18215 | Postgres (bootstrap only) |

Request flow: `bemeapp.ai/blog/x` → client stand-in → engine edge `/s/beme/blog/x` → strip `/s/beme` → BeMe's EmDash `/blog/x`. Site B also reads its profile from the edge's stand-in profile endpoint (`SITE_PROFILE_URL`, file `.runtime/profiles/b.json`, 2 s TTL), which the e2e test edits to prove a live theme change.

The Author token is minted by SQL into each site's database on every seed or test run and kept in memory only (`scripts/demo-sites.ts`, as in M0: EmDash cannot mint a token for a non-Admin user through its API).

Sample content (`scripts/sample-posts.ts`) is taken only from bemeapp.ai's public home, pricing and FAQ pages (read 4 December 2026). Posts whose figures can change or whose ranking is an editorial choice are marked `[SAMPLE]`.
