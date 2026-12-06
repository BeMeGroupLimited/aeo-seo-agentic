/**
 * The admin's motion language (apple-design, better-motion). Springs are critically
 * damped (bounce 0) and take a duration, so the settle time is predictable and every
 * animation can be interrupted from its current value.
 *
 * Motion follows frequency: things used many times a minute (approving keywords, moving
 * through the held queue, typing) do not animate. Springs are for surfaces that arrive
 * (sheets, menus, the toast) and for indicators that travel (segmented thumb, nav marker).
 */
import type { Transition } from "motion/react";

/** Small swaps: labels, icons, a chip appearing. */
export const SPRING_SMALL: Transition = { type: "spring", duration: 0.3, bounce: 0 };
/** Indicators that travel: segmented thumb, the sidebar's current marker. */
export const SPRING_TRAVEL: Transition = { type: "spring", duration: 0.4, bounce: 0 };
/** Panels and sheets. */
export const SPRING_PANEL: Transition = { type: "spring", duration: 0.45, bounce: 0 };
/** Fades that never spring (color and opacity only). */
export const FADE: Transition = { duration: 0.18, ease: [0.2, 0, 0, 1] };
/** Exits run shorter than enters. */
export const EXIT: Transition = { duration: 0.15, ease: [0.2, 0, 0, 1] };
