# Design direction (UI)

Set by the owner 2026-12-04. Applies to every screen in the admin UI and to the shared structure of the reader theme. A site's look (logo, colours, fonts, header and footer) comes from its site profile, so on reader pages these rules govern structure, type and behaviour, not brand.

## The bar

- Clean, premium and calm. Built to Apple's Human Interface Guidelines.
- Anyone can use it on the first try, with no guessing. If a screen needs explaining, the screen is wrong.
- Visually appealing through type, spacing and alignment, not decoration.

## Less is more

From Jakub Krehel, ["Less is more, more or less"](https://jakub.kr/writing/less-is-more):

- Deciding what not to build is the main skill. Ask what each element is for before adding it.
- Simplicity is order brought to complexity, not just removal. Understand the job, then keep only what it needs.
- Simple, predictable screens read faster and feel more credible.
- Motion follows frequency. Things used many times a day do not animate.

## Rules

1. **One job per screen.** The primary action is the most obvious thing on it. Advanced options sit one level deeper.
2. **The layout explains.** Grouping, order and spacing carry meaning. No secondary labels or helper descriptions unless they prevent a real mistake.
3. **No gratuitous elements.** No eyebrows, pill badges, decorative icons, arrows on buttons, gradients, glows or filler copy. Every element must have a purpose you can name.
4. **Plain, specific copy.** Verb-first buttons ("Approve", "Release", "Unpublish post"). Errors say how to fix, next to the field. Use the glossary terms from `docs/spec.md`.
5. **Undo over confirmation.** Reversible actions (reject, unpublish, merge, noindex) act at once and offer undo. Confirm only what cannot be reversed.
6. **Instant feedback.** Respond on press. Frequent actions, such as approving candidates or moving through the held queue, have no animation and full keyboard support.
7. **Motion only with a purpose** (feedback, spatial consistency, state). Critically damped springs or strong ease-out, under 300 ms, with `prefers-reduced-motion` handled.
8. **Every state designed.** Empty, loading, error and long-content states ship with the screen, on mobile as well as desktop.
9. **Accessible by default.** WCAG AA contrast, visible focus, keyboard reachable, system font unless a site profile says otherwise.

## Visual system

- Type: Inter Variable, self-hosted, with `cv11`, `ss01`, `ss03` and tabular numbers. Body 14/20, secondary 13/18, page title 22/28 at 600 with -0.015em tracking. Hierarchy comes from weight and spacing, not size jumps.
- Colour: one cool neutral ramp in oklch, ink-black primary actions, and one restrained accent used only for focus, selection and links. Status colours are muted and always paired with text.
- Space and shape: 8 px base, controls 8 px radius, surfaces 12 px. Shadows only on popovers and menus. Hairline dividers instead of boxes.
- Density: calm, like a well-made native app. Actions appear where the eye already is (row actions on hover, focus or selection; always visible on touch).

## Process for each screen

1. Load every design skill listed below and read this file and the essay above. No external reference galleries (owner decision 2026-12-04: no Mobbin).
2. Sketch the screen around its one job. Cut until nothing more can go.
3. Build it against the real API, then screenshot it at 1440 and 390 and review it critically against this file. Iterate at least twice.
4. Run the antislop Delivery Gate and report each item before calling it done.

Agent skills to load for UI work: `apple-design`, `antislop`, `antislop-ui`, `antislop-human`, `antislop-layoutmobile`, `antislop-copywriting`, `animate`, `emil-design-eng`, `emil-ui-polish`, `emil-design-foundations`, `emil-typography`, `emil-color`, `emil-surfaces`, `emil-component-design`, `emil-forms-and-inputs`, `emil-touch-and-accessibility`, `emil-unslop-design`, `emil-unslop-writing`, `interfaces:better-interface`, `interfaces:better-layout`, `interfaces:better-typography`, `interfaces:better-colors`, `interfaces:better-ui`, `interfaces:better-motion`, `interfaces:better-writing`, `interfaces:better-accessibility`.
