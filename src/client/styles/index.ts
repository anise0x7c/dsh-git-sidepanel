/**
 * Shared base stylesheet assembly.
 *
 * Every visual owner owns one `*.module.css` source: the shared foundation,
 * controls, chrome, menus, forms, states and overlays live under `styles/`,
 * while feature surfaces keep their module beside the component and assemble
 * it in their lazy chunk. Lightning CSS scopes each class to its file, so this
 * module is the single place that fixes the base cascade order. Later modules
 * still override earlier ones.
 *
 * The entry bundle imports only this shared base. Feature styles are exported
 * by `src/client/chunks/*` and installed when their loaded component mounts.
 */

import { css as chrome } from './chrome.module.css'
import { css as controls } from './controls.module.css'
import { css as forms } from './forms.module.css'
import { css as foundation } from './foundation.module.css'
import { css as menus } from './menus.module.css'
import { css as overlays } from './overlays.module.css'
import { css as states } from './states.module.css'

/** Concatenated base stylesheet, installed once per document by `styles.ts`. */
export const CSS = [foundation, controls, chrome, menus, forms, states, overlays].join('\n')
