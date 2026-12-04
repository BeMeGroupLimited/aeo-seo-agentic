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

## Process for each screen

1. Pull three to five references for the pattern from Mobbin (the API key lives outside this repo).
2. Sketch the screen around its one job. Cut until nothing more can go.
3. Build it as a working prototype against the real API, then review it on mobile and desktop.
4. Run the antislop Delivery Gate before calling it done.

Agent skills to load for UI work: `apple-design`, `antislop`, `animate`, `interfaces:better-writing`, `interfaces:better-ui`, `interfaces:better-typography`, `interfaces:better-motion`, `interfaces:better-layout`.
