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
  - Blue only for links, focus and selection.
  - Status colours are Apple's accessible variants, shown as a glyph or a small tinted chip, always with a word.
- **Shape:** 8px controls, 12px surfaces (`surface` utility: white, 1px hairline, no shadow), 6px chips. Pills only for avatars and dots.
- **Depth:** flat. Shadows only on things that float: menus, popovers, sheets, toasts. Translucent material only on the sticky toolbar.
- **Screens:**
  - `Page` gives every screen a sticky toolbar with the title, the subtitle, a breadcrumb back link, and actions on the trailing side.
  - Related rows go in a `Group` (a hairline surface with rows split by inset hairlines).
  - View switches use the `Segmented` control (muted labels, a gliding grey pill).

## Rules

1. **Motion follows frequency.** Approving keywords, moving through the held queue and typing do not animate. Sheets, menus, the toast and travelling indicators use critically damped springs (bounce 0, `src/lib/motion.ts`). Numbers and the budget ring draw in once per visit (GSAP). Reduced motion is honoured everywhere.
2. **Undo over confirmation.** Reversible actions act at once and offer Undo in the toast. Only what can't be undone, or what reaches the public, gets a confirmation dialog.
3. **Every state designed.** Empty, loading (skeleton rows shaped like the data), error (what failed and a retry) and long-content states ship with the screen, at 1440 and 390, light and dark.
4. **Plain, specific copy.** Buttons start with a verb. Errors say how to fix the problem, next to the field. Use the glossary terms from `docs/spec.md`.
5. **Accessible by default.** WCAG AA contrast, a visible focus ring, full keyboard use, 44px touch targets on coarse pointers, and `prefers-reduced-transparency` and `prefers-contrast` handled.
6. **Phones are first-class.** A hairline tab bar for the four main destinations, with More for the rest. Side panes become bottom sheets.

## Process for each screen

Load the design skills (`apple-design`, `antislop` + `antislop-ui`, `interfaces:better-*`). Build against the real API, screenshot at 1440 and 390 in both themes, iterate at least twice, click through every control, then run the antislop Delivery Gate.
