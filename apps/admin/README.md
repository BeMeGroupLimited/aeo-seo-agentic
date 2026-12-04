# Admin UI

React 19 + Vite. Design rules: `docs/design.md`. The whole design system is `src/styles/tokens.css`; every other stylesheet uses only its tokens. `/_styleguide` renders the system on one page. Screens: `docs/screens/admin/`.

Screens per site: Overview, Keywords, Posts (and one post), Knowledge (and the brand pack), Activity, Settings. Global: Sites. Each screen is its own chunk (`React.lazy` in `src/main.tsx`); the shared libraries sit in four stable chunks (`vite.config.ts`). Engine codes become words in one place, `src/lib/words.ts` (post states, gate results, run errors, audit entries); the raw engine text stays in Activity, one click deeper.

```sh
pnpm admin:dev     # Vite on 127.0.0.1:18180, /api proxied to the aeo-dev API on 18100
pnpm admin:build   # apps/admin/dist; the engine serves it at / (SPA fallback, never /api or /internal)
```

The engine image builds the admin in its own stage (`apps/engine/Dockerfile`), so `pnpm mvp:up` serves it at `http://127.0.0.1:18300/`.

Point the dev server at another API with `ADMIN_API_URL` (for one-click dev login, a host API with `ADMIN_DEV_LOGIN=1`, see `infra/dev/README.md`) and change its port with `ADMIN_PORT`.

## Keywords keyboard

| Key | Action |
|---|---|
| `j` `k` (or arrows) | Next, previous keyword |
| `Enter` | Open details |
| `a` / `r` | Approve / reject (the selection, if any) |
| `e` | Edit the question inline (`Enter` saves, `Esc` cancels) |
| `x` | Select |
| `u` | Undo the last action |
| `Esc` | Close details, or clear the selection |
| `?` | Show shortcuts |

## Posts keyboard

| Key | Action |
|---|---|
| `j` `k` (or arrows) | Next, previous post |
| `Enter` | Open the post |
| `e` | Edit a held post |
| `r` | Release a held post |
| `u` | Undo (drop, note delete) |
| `?` | Show shortcuts |

On a post page: `e` edit, `r` release, `Esc` stop editing, `u` undo.

Drop and note delete can't be reversed by the engine, so they wait for the undo toast to close before the request goes out (and go out at once, with `keepalive`, if the page closes first).

## Dev data

`scripts/seed-dev.ts` loads a live research run's output into an existing site through the engine's repositories, plus a few runs, so screens have real content. It reads the output file by path, so client research data stays out of this repository.

```sh
DATABASE_URL=postgres://… node apps/admin/scripts/seed-dev.ts --site bemeapp-ai --file ~/dev/tmp/research-live/run1.out
```

With `--create` it makes BeMe's site from `apps/site/profiles/beme.json` when it's missing. `--brand-pack <file>` loads a drafted brand pack (the brand pack API response) and knowledge chunks from its sourced claims. `--posts <file>,<file>` loads live smoke runs' drafts as held posts with the gate results they really got, plus posts in every other state (`seed-dev-content.ts`). Every file is read by path, so client data stays out of the repository.
