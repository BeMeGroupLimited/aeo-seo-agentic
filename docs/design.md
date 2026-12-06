# Design direction (UI)

Set by the owner 2026-12-06, replacing the earlier direction. Applies to every admin screen and to the shared structure of the reader theme (a site's own look still comes from its site profile).

Reading it as: an internal operations app for KDI operators, as a dense, quiet macOS-style desktop app (Mail, Notes, Finder) built to Apple's Human Interface Guidelines, dial ENERGY 2 / RHYTHM 2 / MOTION 2. Owner references 2026-12-06: two inbox-style productivity apps. Flat white panes split by hairlines, 13–14px type, monochrome icons, grey pills for selection, colour only on status glyphs.

## The bar

- High-class, premium and clean, at desktop density: nothing oversized, nothing cute.
- Anyone can use it on the first try. One job per screen, and the primary action is the most obvious thing on it.
- Character comes from restraint and precision: alignment, hairlines, type weight and small coloured status glyphs. Not from big cards or colour blocks.

## Stack

TanStack Start (SPA mode, file routes in `apps/admin/src/routes`), React 19, Tailwind 4, Motion for springs and presence, GSAP for one-off entrances, Hugeicons for glyphs, Base UI for menus and dialogs, and beUI components vendored in `src/components/motion` (view switcher, switch, drawer, bottom sheet).

## System

The tokens live in `apps/admin/src/styles/app.css`, with the reason for each choice. The primitives live in `apps/admin/src/components/ui`.

- **Type:** the platform face first (SF Pro on Apple devices), with Inter as the stand-in elsewhere. 14px body, 13px secondary, 12px meta. Screen titles are 20px semibold in the toolbar.
- **Colour:**
  - Surfaces: white panes and a faint grey sidebar, with hairline borders (`--border`, `--separator`).
  - Ink (near-black, or near-white in dark) fills the one primary button per screen.
  - Blue only for links and focus. Selection is a neutral grey pill, never blue.
  - Colour where it means something (owner, 2026-12-06): failures in red, held posts in amber, a site's live state, the held count. Data gets softened colour too (owner, later that day: "just not that much like before"): spend bars in each job's colour at 75%, the budget ring in blue, the run calendar as a soft green wash, the token bar, and the ranking bars. Row glyphs, icons and selection stay neutral.
  - Status colours are Apple's accessible variants, shown as a glyph or a small tinted chip, always with a word.
- **Shape:** 8px controls, 12px surfaces (`surface` utility: white, 1px hairline, no shadow), 6px chips. Pills only for avatars and dots.
- **Theme:** dark by default (owner's choice, 2026-12-06). Light and Match system are in the account menu.
- **Card on card** (owner, 2026-12-06, with a phone-app reference): three tones, page → outer card (`shell`, 20px corners) → inner card (`surface`, 14px). The outer card is the lighter layer, and the inner card sits on it a step darker, like an inset well.
  - No hairlines on cards: layers are told apart by tone alone. A card inside a card steps one tone lighter (`--card-nested`). Fields keep their borders.
  - The outer card hugs its inner card with a thin 6px rim on the sides and bottom.
  - Only the top is taller: a 40px label band (`ShellHeader`) with a quiet 13px label and an optional note or action on the right.
  - The corners stay concentric (20 = 14 + 6).
  - The split screens' detail pane follows the same pattern, with a label (Keyword, Post, Entry, Run, Change).
- **Depth:** no shadows on cards; the tones carry depth. Shadows only on things that float: menus, popovers, sheets, toasts. Translucent material only on the sticky toolbar.
- **Information:** never bare. Lists say what each item did or holds: run outcomes come from `src/lib/run-story.ts` ("Published 'X', all checks passed", "Found 31 questions, kept 25"). Pipeline stages name their front item, and times are exact ("Dec 4, 11:04 PM"). Routine indexing runs are hidden by default.
- **Publishing switch:** "Go live" and "Pause" are labelled buttons beside a status label, never a segmented control. Arrow keys must not be able to put a client's site live.
- **Screens:**
  - `Page` gives every screen a sticky toolbar with the title, the subtitle, a breadcrumb back link, and actions on the trailing side.
  - Related rows go in a `Group` (a hairline surface with rows split by inset hairlines).
  - View switches use the `Segmented` control (muted labels, a gliding grey pill).
  - List screens (Keywords, Posts, Knowledge, Activity) use the inbox layout, `SplitView`: a list column with the selected item's detail always open beside it on desktop.
  - Every row leads with a tinted glyph for its kind (`src/lib/glyphs.ts`). Scores are drawn as `SignalMeter` bars, not bare numbers.

## Sidebar

After the owner's reference (2026-12-06), from top to bottom:
- The site switcher, with a collapse button.
- A search field (⌘K) that opens a command menu over pages, sites, keywords and posts.
- Roomy rows (18px glyph, 14px label) in two groups split by a divider. The current row is a grey pill. Counts are pills, and held posts are red.
- The Sites list, with each site's icon (or its initial when it has none) and a green dot while it publishes, plus "+" for Add site (`/sites?add=1`).

A site's icon is set in Settings › Site: upload an image (cropped to a square 128px PNG in the browser and stored inline in the site profile), use the site's own favicon, or remove it. It shows wherever the site appears in the admin (sidebar, switcher, Sites list), never on the blog.
- The account.

Collapsed, it becomes an icon rail. Each row keeps its glyph, its pill marker and its accessible name, and the collapse button carries `aria-expanded`.

## Alignment

One edge per level, never a new one per component (owner 2026-12-06: "better alignments").

- Section titles sit on the card edge, which is also the page title's edge.
- Everything inside a card starts 16px in. Row hairlines start where the text does.
- In split screens, the toolbar title, list headers, day labels and row glyphs share one edge, 20px in from the list column. Row text starts 56px in, and the detail pane's content 32px in.
- Cards in one row share their top and bottom edges. Paired section headers share a baseline, and their trailing notes end flush with the card's edge.
- The sidebar's top band is exactly the toolbar's height, so the top hairline runs straight across the panes.
- Toolbar title, breadcrumb and subtitle share one baseline.
- Icons and text (owner, 2026-12-06): in a row whose text runs to more than one line, the leading icon, the trailing time and the row actions all centre on the first line. Each sits in a box exactly one title line tall (`h-5` for 14px text) and overflows it evenly, never nudged with top padding. An icon heading a self-contained name block (an avatar with a name and a subtitle) centres on the whole block. Measured, no icon-and-text pair is off by 1.5px or more.

## Rules

1. **Motion follows frequency.** Approving keywords, moving through the held queue and typing do not animate. Sheets, menus, the toast and travelling indicators use critically damped springs (bounce 0, `src/lib/motion.ts`). Numbers and the budget ring draw in once per visit (GSAP). Reduced motion is honoured everywhere.
2. **Undo over confirmation.** Reversible actions act at once and offer Undo in the toast. Only what can't be undone, or what reaches the public, gets a confirmation dialog.
3. **Every state designed.** Empty, loading (skeleton rows shaped like the data), error (what failed and a retry) and long-content states ship with the screen, at 1440 and 390, light and dark.
4. **Less is more** (Jakub Krehel, "Less is more, more or less"; owner, 2026-12-06): no secondary labels, descriptions, hints, eyebrows or summary lines that repeat what the layout already shows. Let the layout do the explaining. Keep data, real states, error messages that say how to fix a problem, and the labels a control needs. Empty states are a title and the one action.
5. **Plain, specific copy.** Buttons start with a verb. Errors say how to fix the problem, next to the field. Use the glossary terms from `docs/spec.md`.
6. **Accessible by default.** WCAG AA contrast, a visible focus ring, full keyboard use, 44px touch targets on coarse pointers, and `prefers-reduced-transparency` and `prefers-contrast` handled.
7. **Phones are first-class.** A hairline tab bar for the four main destinations, with More for the rest. Side panes become bottom sheets.

## Process for each screen

Load the design skills (`apple-design`, `antislop` + `antislop-ui`, `interfaces:better-*`). Build against the real API, screenshot at 1440 and 390 in both themes, iterate at least twice, click through every control, then run the antislop Delivery Gate.
