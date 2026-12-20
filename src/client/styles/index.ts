/**
 * Sidebar stylesheet assembly.
 *
 * Every visual owner owns one `*.module.css` source: the shared foundation,
 * controls, chrome, menus, forms, states and overlays live under `styles/`,
 * while feature surfaces keep their module beside the component. The build's
 * CSS-module transform scopes each class to its file, so this module is the
 * single place that fixes cascade order. Later modules still override earlier
 * ones; keep shared primitives before the feature surfaces that refine them.
 *
 * Add a new module by importing its `css` export and placing it where its
 * cascade belongs. `test/style-architecture.test.ts` reads this module to
 * confirm every stylesheet participates and that each class has one owner.
 */

import { css as diff } from '../diff/DiffPanel.module.css'
import { css as commitBox } from '../panel/views/CommitBox.module.css'
import { css as commitDetails } from '../panel/views/CommitDetails.module.css'
import { css as graph } from '../panel/views/graph/graph.module.css'
import { css as output } from '../panel/views/OutputPanel.module.css'
import { css as pickerPanel } from '../panel/views/PickerPanel.module.css'
import { css as repositories } from '../panel/views/RepositoriesSection.module.css'
import { css as syncStatus } from '../panel/views/SyncStatus.module.css'
import { css as aiCommitSettings } from '../settings/AiCommitSettings.module.css'
import { css as chrome } from './chrome.module.css'
import { css as controls } from './controls.module.css'
import { css as forms } from './forms.module.css'
import { css as foundation } from './foundation.module.css'
import { css as menus } from './menus.module.css'
import { css as overlays } from './overlays.module.css'
import { css as states } from './states.module.css'

/** Concatenated stylesheet, injected once per document by `styles.ts`. */
export const CSS = [
  foundation,
  controls,
  chrome,
  menus,
  forms,
  states,
  overlays,
  commitBox,
  commitDetails,
  pickerPanel,
  syncStatus,
  repositories,
  output,
  graph,
  diff,
  aiCommitSettings,
].join('\n')
