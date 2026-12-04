# Site profile theme

One image serves every site. What makes a site's blog look like its client's own site is the **site profile** theme: a JSON object the engine gives each site container at runtime. Changing it needs no rebuild.

- Schema in code: `src/lib/profile-schema.ts` (Zod). The engine's site profile schema should use the same field names.
- Examples: `profiles/beme.json` (BeMe, taken from bemeapp.ai) and `profiles/demo-b.json` (a neutral second site).

## How a site gets its profile

| Env var | Required | What |
|---|---|---|
| `SITE_PROFILE_JSON` | yes | The profile as one JSON object. The engine sets it when it provisions the site container. |
| `SITE_PROFILE_URL` | no | An engine-internal endpoint that returns the same JSON. Fetched at most once per TTL. If the fetch fails or the JSON is invalid, the site keeps the last good profile (at first, the env value) and logs a warning, so a broken admin edit never takes a blog down. |
| `SITE_PROFILE_TOKEN` | no | Sent as `Authorization: Bearer …` to `SITE_PROFILE_URL`. The engine's endpoint (`GET /internal/sites/{id}/site-profile`) requires the site's own internal token; provisioning sets it. |
| `SITE_PROFILE_TTL_SECONDS` | no | Refresh interval for `SITE_PROFILE_URL`. Default `60`. |
| `EMDASH_SITE_URL` | yes | The client's public origin. Canonical URLs, JSON-LD and the sitemap come from it, never from request headers. Its host must equal the profile's `domain`. |

The container's entry (`scripts/start.ts`) validates `SITE_PROFILE_JSON` before the server starts. A missing or invalid profile stops the container with exit code 1 and one line per problem:

```
[site-profile] SITE_PROFILE_JSON is not a valid site profile:
  - colors.accent: must be a hex colour such as #181528
  - colors.text: text on background has contrast 1.92:1, below the 4.5:1 WCAG AA minimum
```

## Shape

```ts
{
  siteName: string            // 1-60. Page titles ("{post} | {siteName}"), og:site_name
  domain: string              // the client's host, e.g. "bemeapp.ai"; must match EMDASH_SITE_URL
  path: string                // the site path, "/blog"; must match the image's base path
  language?: string           // BCP 47, default "en"; <html lang>, dates, JSON-LD inLanguage
  legalName?: string          // copyright line and JSON-LD publisher; default siteName
  blog?: {
    title?: string            // default "Blog"; index <h1>, breadcrumb
    description?: string      // index intro and meta description, ≤ 200
  }
  logo: {
    text: string              // the wordmark: the logo image's alt text, or shown as text when there is no src
    src?: string              // root-relative path on the client domain or an https URL
    width?: number            // intrinsic size of the image, for its aspect ratio (shown 28px high)
    height?: number
  }
  colors: {                   // hex only: #rgb or #rrggbb
    background: string        // page background
    text: string              // body text, headings; also the call-to-action panel
    accent: string            // links' underline, focus ring, buttons. Never used for text
    muted: string             // secondary text: dates, captions, nav links
    surface: string           // the answer panel, stats, footer
  }
  fonts?: {
    heading?: string          // family name ("At Hauss") or generic: serif | sans-serif | system-ui | monospace
    body?: string             // same; default: the system font stack
    headingWeight?: number    // 100-900, default 600; use a weight the heading font ships
    cssUrl?: string           // a stylesheet with @font-face rules (root-relative or https)
    faces?: {                 // or declare the font files directly (max 12)
      family: string          // must be fonts.heading or fonts.body
      url: string             // root-relative or https; .woff2 preferred
      weight?: number | "100 900"   // default 400
      style?: "normal" | "italic"   // default normal
    }[]
  }
  header?: { label, href }[]  // max 8; the client's main navigation
  headerCta?: string          // id of one of ctas[]: a button at the end of the header
  footer?: {                  // max 6 groups
    heading?: string
    links: { label, href }[]  // 1-12
  }[]
  ctas?: {                    // max 12; posts reference them by id
    id: string                // lowercase slug, e.g. "signup"
    label: string             // the button text, verb first
    href: string
    title?: string            // heading of the call-to-action panel
    text?: string             // one sentence under it, ≤ 200
  }[]
}
```

`href` values are root-relative paths on the client domain (`/pricing`, `/#features`), `https://` URLs or `mailto:` links. Unknown keys are rejected, so a typo fails loudly instead of being ignored.

### Checked when the profile is read

- **Contrast (WCAG AA):** `text` and `muted` reach 4.5:1 on both `background` and `surface`; `accent` reaches 3:1 on `background` (it marks focus and links, as non-text contrast).
- **Button labels:** the theme writes button text in white or in `text`, whichever contrasts more with `accent`, and rejects the profile if neither reaches 4.5:1. (BeMe's orange `#fd6029` with white is 3.05:1, so BeMe's buttons get its ink `#181528` at 5.85:1.)
- **Fonts:** every face belongs to the heading or body family. Emphasis uses 600, or the heaviest declared body weight up to 700, so the browser never fakes a bold the font does not ship.
- `domain` equals `EMDASH_SITE_URL`'s host and `path` equals the image's base (`/blog`).
- `headerCta` names an existing CTA; CTA ids are unique.

## How the theme uses it

The values become CSS custom properties in one inline `<style>` in `<head>` (`src/lib/theme.ts`), on top of one shared stylesheet. There is no client-side JavaScript. Fonts from `faces` get `@font-face` rules; the heading and body upright faces are preloaded.

| Profile | Where it shows |
|---|---|
| `logo` | header, linked to the client's home `/`; JSON-LD `Organization.logo` |
| `colors` | everything; the answer panel uses `surface`, the closing CTA inverts `text` and `background` |
| `header`, `headerCta` | header links; below 960px wide they fold into a native `<details>` "Menu" |
| `footer`, `legalName` | footer link groups and "© {year} {legalName}" |
| `ctas` | the post's closing CTA (`data.cta`, else the first CTA) and inline `cta` blocks |
| `blog` | the index page and breadcrumb |

## BeMe's values and where they came from

Read from https://bemeapp.ai on 4 December 2026 in headless Chrome (computed styles, the app's CSS custom properties and its stylesheet). BeMe's own `/blog` page ("Coming soon") was the closest reference for a reader page.

| Field | Value | Source |
|---|---|---|
| `colors.background` | `#ffffff` | `--background: 0 0% 100%`; `/blog` body background |
| `colors.text` | `#181528` | `--foreground: 250 30% 12%`; `/blog` body and `h1` colour `rgb(24, 21, 40)` |
| `colors.accent` | `#fd6029` | `--brand-orange`, `<meta name="theme-color">`, `--primary: 15.6 98.1% 57.6%` |
| `colors.muted` | `#6a6a81` | `--muted-foreground: 240 10% 46%`; `/blog` intro text colour `rgb(106, 106, 129)` |
| `colors.surface` | `#f5f5fa` | `--muted: 235 30% 97%` |
| `fonts.heading` | At Hauss, 400 and 500 | `/blog` `h1` font-family `"At Hauss", Inter, system-ui`; `@font-face` at `/fonts/AtHauss/AtHauss-{Regular,Medium}.woff2` |
| `fonts.body` | Inter, 400 and 500 | body font-family `Inter, system-ui`; `@font-face` at `/fonts/Inter/Inter-{Regular,Medium}.woff2` (BeMe ships no heavier Inter, so emphasis is 500) |
| `fonts.headingWeight` | 500 | BeMe sets display headings in At Hauss 400 and section headings at 500; 500 keeps `h3` distinct from body text |
| `logo` | `/brand/icon-wordmark-black.svg`, 410×119, alt "BeMe" | the logo in BeMe's `/blog` header (the black wordmark; the homepage uses `logo-white.svg` on orange) |
| `header` | How it works, Features, Platforms, Pricing, Agencies, Team, Log in | homepage header links and their hrefs (`/#how-it-works` …); in-page anchors made root-relative so they work from `/blog` |
| `headerCta` | "Get started free" → `/signup` | homepage header button ("Get started", `/signup`); label from BeMe's closing CTA |
| `footer` | Product, Platforms, Resources, Company, Legal | homepage footer columns, natural case, same links |
| `legalName` | BeMe Group Limited | footer "© 2026 BeMe Group Limited." |
| `ctas.signup` | "Ready to clone yourself?" / "Get your BeMe live in under 10 minutes. No charge to start. Cancel anytime." / "Get started free" → `/signup` | the homepage's closing section (its "Join 2,400+ creators" line left out) |
| `ctas.help` | "Still need help?" / "Message the support desk on Telegram and a real person picks it up." / "Chat with support on Telegram" → `https://t.me/BeMeSupportBot` | `/help` page |
| `blog.description` | "Creator playbooks, product updates and stories from the BeMe team." | adapted from BeMe's `/blog` page: "Creator playbooks, product updates, and stories are on the way." |

The logo and font paths are root-relative because the blog lives on bemeapp.ai, where BeMe already serves those files. The local demo copies them into a git-ignored folder (`pnpm demo:assets`); the fonts are BeMe's licensed files and are never committed. Without them the logo falls back to its alt text and the fonts to the system stack.
