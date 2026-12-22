/**
 * Unified-diff chunk: the diff panel and its feature stylesheet.
 */

import { css as diff } from '../diff/DiffPanel.module.css'

export { DiffPanel } from '../diff/DiffPanel.tsx'

/** Diff-only stylesheet installed while a loaded diff panel is mounted. */
export const CSS = diff
