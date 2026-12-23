/**
 * Pure panel model: state tree, events, effects and transitions.
 *
 * No React, no request layer, no locale and no timers. Async work and DOM
 * lifecycles stay in hooks and the effect runtime; the model only decides
 * what state means and what effect (if any) a transition asks for.
 *
 * The implementation is split by state slice under `./model/`; this module is
 * the stable public entry point for consumers and tests.
 */

export * from './model/effects.ts'
export * from './model/events.ts'
export * from './model/selectors.ts'
export * from './model/state.ts'
export { transitionPanel } from './model/transition.ts'
