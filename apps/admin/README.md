# Admin UI

React 19 + Vite. Design rules: `docs/design.md`. The whole design system is `src/styles/tokens.css`; every other stylesheet uses only its tokens. `/_styleguide` renders the system on one page. Screens: `docs/screens/admin/`.

```sh
pnpm admin:dev     # Vite on 127.0.0.1:18180, /api proxied to the aeo-dev API on 18100
pnpm admin:build   # apps/admin/dist; the engine serves it at / (SPA fallback, never /api or /internal)
```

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

## Dev data

`scripts/seed-dev.ts` loads a live research run's output into an existing site through the engine's repositories, plus a few runs, so screens have real content. It reads the output file by path, so client research data stays out of this repository.

```sh
DATABASE_URL=postgres://… node apps/admin/scripts/seed-dev.ts --site bemeapp-ai --file ~/dev/tmp/research-live/run1.out
```
