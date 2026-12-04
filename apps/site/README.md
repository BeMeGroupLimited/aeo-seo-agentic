# apps/site: the EmDash site template

The production store and reader theme every client site runs: Astro 7 + EmDash 1.7 on Node, served under the site path `/blog`. One image serves every site; at runtime each container gets its database (`PG*`), its public origin (`EMDASH_SITE_URL`) and its site profile (`SITE_PROFILE_JSON`, optional `SITE_PROFILE_URL`).

| Doc | What |
|---|---|
| `CONTENT_MODEL.md` | The posts collection and Portable Text blocks: the contract for the engine's EmDash `ContentStore` adapter |
| `THEME.md` | The site profile theme: JSON shape, validation, and BeMe's values with their sources |
| `HOOKUP.md` | The one rewrite a client adds (Vercel, Next.js, Netlify, Nginx, Cloudflare), robots.txt and sitemap lines |

## Layout

- `seed/seed.json`: the posts collection.
- `src/pages/[slug].astro`: one route for all six templates; `index.astro` (latest posts), `404.astro`, `500.astro`.
- `src/components/`: post parts (FAQ, sources, CTA) and `blocks/`, one renderer per custom Portable Text block.
- `src/lib/`: `site.ts` (every public URL from config), `profile*.ts` (load and validate the site profile), `theme.ts` (profile to CSS), `content-model.ts` (validate posts), `structured-data.ts` (JSON-LD).
- `src/styles/site.css`: the shared structure and type (`docs/design.md`); brand values arrive as CSS custom properties.
- `scripts/start.ts`: container entry; validates the profile, then starts the server.
- `profiles/`: `beme.json`, `demo-b.json`.

Its own pnpm root and lockfile, so the image build context is this folder alone. Build the image with `~/dev/heavy podman build --jobs 1 -t localhost/aeo-site:dev apps/site` (or `pnpm demo:up`, which builds it when missing). Run it locally with `pnpm demo:up` from the repo root (`infra/demo/README.md`).
