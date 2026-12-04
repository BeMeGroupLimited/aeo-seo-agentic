# Posts content model (the store contract)

The engine's EmDash `ContentStore` adapter writes posts against this document. The writer's structured **draft** maps onto one **post** in the site's EmDash store. The theme renders it at `{client origin}/blog/{slug}`.

- Schema source: `seed/seed.json` (EmDash applies it on a site's first request).
- Runtime validation of the custom blocks: `src/lib/content-model.ts`. Keep the three in step.
- EmDash pin: `emdash@1.7.0`. Field slugs must be lowercase snake_case (`^[a-z][a-z0-9_]*$`), which is why the JSON-LD field is `json_ld_types`.

## Write path

All calls go to the site's API on the engine-internal hop, never through a client domain:

```
{engine-internal}/s/{site}/_emdash/api/content/posts…   ->   site's /_emdash/api/content/posts…
```

Every call sends `Authorization: Bearer ec_pat_…` with the site's **Author** token (scopes `content:read content:write media:read media:write`). Responses are an envelope: `{ "success": true, "data": … }` or `{ "success": false, "error": { "code", "message", "details" } }`.

| Step | Call | Success |
|---|---|---|
| Find by slug | `GET /content/posts/{slug}` (id or slug) | `200`, `data.item` (see "Read shape"); `404` if absent |
| Create (as draft) | `POST /content/posts` with `{ slug, data, seo? }` | `201`, `data.item.id` |
| Update | `PUT /content/posts/{id}` with `{ data?, seo?, slug? }` | `200` |
| Publish | `POST /content/posts/{id}/publish` | `200`; the page and sitemap update on the next request |
| Unpublish | `POST /content/posts/{id}/unpublish` | `200`; back to draft, the page returns `404` at once |

Create and update leave a draft; nothing is public until **publish**. To update a live post, `PUT` then `publish` again. The Author role can only edit, publish or unpublish posts it created.

A field that fails the schema returns `400 VALIDATION_ERROR`, for example:

```json
{ "success": false, "error": { "code": "VALIDATION_ERROR", "message": "template: Invalid option: expected one of \"answer\"|\"compare\"|\"howto\"|\"glossary\"|\"best\"|\"stats\"", "details": { "issues": [{ "path": "template", "code": "invalid_value", "message": "…" }] } } }
```

## Request body

```ts
{
  slug: string                // lowercase, a-z 0-9 and "-"; becomes /blog/{slug}
  data: PostData              // the fields below
  seo?: {                     // EmDash's SEO panel ("seo" support)
    title?: string | null       // <title> and og:title override, max 200
    description?: string | null // meta description override, max 500 (default: the answer)
    noIndex?: boolean           // true -> robots "noindex, follow", hidden from the blog index (feedback "noindex")
    // canonical and image are ignored by the theme: canonical always comes from site config
  }
}
```

## `data` fields

| Field | Type | Required | Limits | Rendered as |
|---|---|---|---|---|
| `title` | string | yes | 1–120 chars | `<h1>`, `<title>` (`{title} \| {siteName}`), JSON-LD `headline` |
| `template` | `"answer" \| "compare" \| "howto" \| "glossary" \| "best" \| "stats"` | yes | one of six | page class and JSON-LD types (below) |
| `answer` | string (plain text) | yes | 1–600 chars; **40–60 words** is the engine's structure gate, not enforced by the store | the first thing after the title, in a panel; meta description; JSON-LD `abstract`; `speakable` |
| `body` | Portable Text array | no | see "Body" | the sections |
| `faq` | `{ question, answer }[]` | no | max 12; question ≤ 200, answer ≤ 1200 chars, plain text | "Frequently asked questions" (`h2`, each question `h3`) and `FAQPage` |
| `sources` | `{ title, url, publisher? }[]` | no | max 20; `url` http(s) | numbered "Sources" list; JSON-LD `citation` |
| `cta` | string | no | an id from the site profile's `ctas[]` (`^[a-z0-9][a-z0-9-]{0,39}$`) | the closing call to action; unknown or empty uses the profile's first CTA |
| `last_updated` | ISO 8601 datetime | no | | "Updated {date}" and `dateModified`; default EmDash's `updatedAt` |
| `json_ld_types` | `("FAQPage" \| "HowTo" \| "DefinedTerm" \| "ItemList")[]` | no | | optional JSON-LD types the post asks for; empty means the template's defaults |

Text everywhere is plain text: the store never takes HTML, and the theme never renders raw HTML. Inline formatting and links live in Portable Text spans only.

## Templates

Every template reads in the same order: breadcrumb, title, updated date, **the answer**, the body (which carries the template's structure), FAQ, sources, call to action. The template decides the JSON-LD and which structural block the engine's structure gate should require.

| `template` | Structural block the body should contain | JSON-LD (always `WebPage`, `BlogPosting`, `Blog`, `BreadcrumbList`, `Organization`) | Default `json_ld_types` |
|---|---|---|---|
| `answer` | any (a `callout` of key takeaways works well) | + `FAQPage` if FAQ | `FAQPage` |
| `compare` | `comparison` | + `FAQPage` | `FAQPage` |
| `howto` | `steps` | + `HowTo` (from the first `steps`), `FAQPage` | `FAQPage`, `HowTo` |
| `glossary` | `definition` | + `DefinedTerm` (from the first `definition`), `FAQPage` | `FAQPage`, `DefinedTerm` |
| `best` | `rankedList` | + `ItemList` (from the first `rankedList`), `FAQPage` | `FAQPage`, `ItemList` |
| `stats` | `stat` blocks | `BlogPosting.citation` lists every source and every stat's source | `FAQPage` |

An optional type is emitted only when the post asks for it (or the template default does) **and** the content exists: no FAQ items means no `FAQPage`.

Why no `Dataset` for `stats`: schema.org `Dataset` describes a downloadable dataset. Figures quoted in a post are not that, so the honest markup is an article whose `citation` names each figure's source.

## Body (Portable Text)

`body` is an array of blocks. Each block has a `_type`; `_key` (any short unique string) is optional but recommended.

### Standard text blocks

```json
{ "_type": "block", "_key": "p1", "style": "normal", "markDefs": [], "children": [{ "_type": "span", "_key": "s1", "text": "Plain text", "marks": [] }] }
```

- `style`: `normal`, `h2`, `h3`, `blockquote`. `h1` renders as `h2` (the title is the only `h1`); `h4`–`h6` render as `h3`. Start each section with an `h2`.
- Lists: add `"listItem": "bullet" | "number"` and `"level": 1` to consecutive blocks.
- Marks: `strong`, `em`, and links. A link is a `markDefs` entry `{ "_type": "link", "_key": "l1", "href": "/blog/other-post" }` referenced from a span's `marks: ["l1"]`.
  - Internal links: root-relative paths on the client domain (`/blog/{slug}`, `/pricing`).
  - Outbound links: absolute `https://` URLs. The engine's structure gate keeps them to the site's allowed domains.
- Also rendered: `code` (`{ code, language? }`), `break`, `pullquote`.
- Not rendered on reader pages (dropped with a log line): `htmlBlock`, `iframe`, `embed`, `image`, `gallery`, `video`, `file`, `cover`, `columns`, `button`, `buttons` and EmDash's own `table`. Uploaded media is not reachable on the client domain in the MVP (`docs/m0-findings.md`, decision 5). Use `dataTable` for tables.

### Custom blocks

A custom block that does not match its shape is skipped (and logged), never half-rendered. All strings are plain text and trimmed; empty strings count as missing.

#### `dataTable`: a plain table

```json
{ "_type": "dataTable", "caption": "Credits by plan", "columns": ["Plan", "Credits"], "rowHeaders": true,
  "rows": [["Free", "600 when you join"], ["Basic", "3,000 a month"]] }
```

| Field | Type | Limits |
|---|---|---|
| `caption` | string | optional, ≤ 200 |
| `columns` | string[] | 1–8, each ≤ 80 |
| `rows` | string[][] | 1–50 rows; each cell ≤ 300; missing cells render empty |
| `rowHeaders` | boolean | optional; the first cell of each row becomes a row header |

#### `callout`: key takeaways or a note

```json
{ "_type": "callout", "tone": "takeaway", "points": ["1 credit = 1 reply.", "Replies pause at zero."] }
```

| Field | Type | Limits |
|---|---|---|
| `tone` | `"takeaway" \| "note" \| "warning"` | default `note`; `takeaway` gets the title "Key takeaways" unless `title` is set |
| `title` | string | optional, ≤ 120 |
| `text` | string | ≤ 600; `text` or `points` is required |
| `points` | string[] | 1–8, each ≤ 300 |

#### `steps`: the how-to steps (`howto`)

```json
{ "_type": "steps", "title": "Connect Telegram step by step", "totalTime": "PT10M",
  "items": [{ "name": "Open your profile settings", "text": "In Settings, open Profile." }, { "name": "…", "text": "…" }] }
```

| Field | Type | Limits |
|---|---|---|
| `title` | string | optional, ≤ 120; rendered as `h2` (omit it when an `h2` already introduces the steps) |
| `totalTime` | ISO 8601 duration | optional (`PT10M`, `PT1H30M`); only `HowTo.totalTime` |
| `items` | `{ name, text }[]` | 2–20; `name` ≤ 120, `text` ≤ 800 |

Each step gets the anchor `#step-{n}`, which `HowToStep.url` uses.

#### `comparison`: the comparison table (`compare`)

```json
{ "_type": "comparison", "caption": "Plans at their regular prices", "items": ["Free", "Basic"],
  "rows": [{ "feature": "Price", "values": ["$0", "$99 a month"] }], "verdict": "Basic halves the commission." }
```

| Field | Type | Limits |
|---|---|---|
| `items` | string[] | the things compared, 2–4, each ≤ 60 |
| `rows` | `{ feature, values }[]` | 1–30; `feature` ≤ 120; `values.length` must equal `items.length`, each ≤ 200 |
| `caption` | string | optional, ≤ 200 (default "A vs B compared") |
| `verdict` | string | optional, ≤ 600; shown under the table |

#### `definition`: the defined term (`glossary`)

```json
{ "_type": "definition", "term": "Persona name", "text": "The name your BeMe uses for itself in DMs.", "aliases": ["Display name"] }
```

| Field | Type | Limits |
|---|---|---|
| `term` | string | ≤ 80 |
| `text` | string | ≤ 600 |
| `aliases` | string[] | optional, ≤ 6; "Also called …" and `DefinedTerm.alternateName` |

#### `rankedList`: the ranked picks (`best`)

The order of `items` is the rank (1 first).

```json
{ "_type": "rankedList", "title": "Five things to do before going live",
  "items": [{ "name": "Set your boundaries", "bestFor": "keeping your BeMe on-brand", "text": "…", "url": "/blog/other-post" }] }
```

| Field | Type | Limits |
|---|---|---|
| `title` | string | optional, ≤ 120; rendered as `h2` |
| `items` | `{ name, text, bestFor?, url? }[]` | 2–20; `name` ≤ 120, `text` ≤ 1000, `bestFor` ≤ 120 (shown as "Best for …"), `url` root-relative or http(s) |

Each pick gets the anchor `#pick-{n}`; `ItemList` uses `url` or that anchor.

#### `stat`: one figure with its source (`stats`)

Consecutive `stat` blocks render as one grid.

```json
{ "_type": "stat", "value": "2,400+", "label": "Active creators, as stated on the BeMe homepage",
  "source": { "title": "BeMe homepage", "url": "https://bemeapp.ai/" }, "asOf": "2026-12-04" }
```

| Field | Type | Limits |
|---|---|---|
| `value` | string | ≤ 40, as it should read ("3 to 5 days") |
| `label` | string | ≤ 160, what the figure measures |
| `source` | `{ title, url }` | required: no figure without a source; `url` http(s) |
| `asOf` | ISO date | optional (`YYYY-MM-DD`) |

#### `cta`: an inline call to action

```json
{ "_type": "cta", "ctaId": "help" }
```

`ctaId` is an id from the site profile's `ctas[]`. Unknown ids render nothing (and log). The post's closing CTA comes from `data.cta`, not from this block.

### Heading order

The theme keeps one `h1` and no skipped levels: an untitled `steps` or `rankedList` before any `h2` puts its item names at `h2`; otherwise they are `h3`. Writers should still open each section with an `h2`.

## Example: `POST /content/posts` (howto)

```json
{
  "slug": "how-to-connect-telegram-to-beme",
  "data": {
    "title": "How to connect Telegram to BeMe",
    "template": "howto",
    "answer": "To connect Telegram, open Settings in your BeMe dashboard, go to Profile and scroll to Telegram. Pick your country code, enter the phone number your fans message, tap Send code, then enter the code Telegram sends inside the Telegram app. If your account has a cloud password, enter it next.",
    "body": [
      { "_type": "block", "_key": "b1", "style": "normal", "markDefs": [],
        "children": [{ "_type": "span", "_key": "s1", "text": "Your BeMe replies to fans through your Telegram account. Connecting Telegram is required to go live.", "marks": [] }] },
      { "_type": "block", "_key": "b2", "style": "h2", "markDefs": [],
        "children": [{ "_type": "span", "_key": "s2", "text": "Connect Telegram step by step", "marks": [] }] },
      { "_type": "steps", "_key": "b3", "items": [
        { "name": "Open your profile settings", "text": "In your BeMe dashboard, open Settings, then Profile, and scroll to Telegram." },
        { "name": "Enter your phone number", "text": "Pick your country code and enter the number of the Telegram account your fans message." },
        { "name": "Send the login code", "text": "Tap Send code. Telegram sends the code inside the Telegram app, not by text message." }
      ] },
      { "_type": "block", "_key": "b4", "style": "normal", "markDefs": [{ "_type": "link", "_key": "l1", "href": "/blog/what-is-a-persona-name" }],
        "children": [
          { "_type": "span", "_key": "s3", "text": "New to BeMe? Read ", "marks": [] },
          { "_type": "span", "_key": "s4", "text": "what a persona name is", "marks": ["l1"] },
          { "_type": "span", "_key": "s5", "text": ".", "marks": [] }
        ] },
      { "_type": "cta", "_key": "b5", "ctaId": "help" }
    ],
    "faq": [
      { "question": "Can I use a different number than the one I signed up with?", "answer": "Yes. Your Telegram number is separate from your BeMe email." }
    ],
    "sources": [
      { "title": "Frequently asked questions", "url": "https://bemeapp.ai/faq", "publisher": "BeMe" }
    ],
    "cta": "signup",
    "last_updated": "2026-12-04T09:00:00Z",
    "json_ld_types": ["FAQPage", "HowTo"]
  },
  "seo": { "description": null, "noIndex": false }
}
```

Then `POST /content/posts/{id}/publish`. Six complete examples, one per template, are in `infra/demo/scripts/sample-posts.ts`; `infra/demo/scripts/demo-sites.ts` has the create-or-update-then-publish flow (`upsertPublished`).

## Read shape

`GET /content/posts/{id or slug}` returns `data.item` with `id`, `slug`, `status` (`draft | published | scheduled`), `data` (the fields above), `seo` (`title, description, image, canonical, noIndex`), `createdAt`, `updatedAt`, `publishedAt`, `version`, `liveRevisionId`, `draftRevisionId`, `authorId`, `locale`, and the envelope carries `_rev` beside `item` (`response.data._rev`) for optimistic concurrency (`PUT` accepts it as `_rev`). For `ContentStore.list(site, since)`, use `GET /content/posts?…` (EmDash's cursor-paginated list).

## Mapping from the draft (spec "Draft shape")

| Draft | Post |
|---|---|
| template | `data.template` |
| slug | `slug` |
| title | `data.title` |
| meta (title, description) | `seo.title`, `seo.description` (canonical is never sent: it comes from the site profile) |
| 40–60 word answer | `data.answer` |
| sections of blocks | `data.body`: an `h2` block per section heading, then its text blocks and custom blocks |
| FAQ | `data.faq` |
| tables | `dataTable` or `comparison` blocks |
| internal and outbound links | link marks in `body` spans (`/blog/…` or allowed `https://` domains); `rankedList.items[].url` |
| claims with knowledge chunk ids | not stored in the post: they stay in the engine's `posts` row for the facts gate. Citable public sources go to `data.sources` and `stat.source`. |
| JSON-LD types | `data.json_ld_types` |
| primary CTA | `data.cta` (a site profile CTA id) |
