/**
 * Source-control panel chunk.
 *
 * The entry bundle loads this file on demand through `require.async`, so the
 * panel assembly, its hooks and views, and their feature styles stay out of
 * `client.js` until the Git tab first mounts. The shared base styles keep
 * living in `src/client/styles/index.ts`.
 */

import { css as commitBox } from '../panel/views/CommitBox.module.css'
import { css as commitDetails } from '../panel/views/CommitDetails.module.css'
import { css as graph } from '../panel/views/graph/graph.module.css'
import { css as output } from '../panel/views/OutputPanel.module.css'
import { css as pickerPanel } from '../panel/views/PickerPanel.module.css'
import { css as repositories } from '../panel/views/RepositoriesSection.module.css'
import { css as syncStatus } from '../panel/views/SyncStatus.module.css'
import { css as workspaceSection } from '../panel/views/WorkspaceSection.module.css'

export { GitPanel } from '../panel/GitPanel.tsx'

/** Panel-only stylesheet installed while a loaded panel is mounted. */
export const CSS = [
  commitBox,
  commitDetails,
  pickerPanel,
  syncStatus,
  repositories,
  workspaceSection,
  output,
  graph,
].join('\n')
