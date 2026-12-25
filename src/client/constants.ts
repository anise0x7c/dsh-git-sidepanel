/**
 * Identifiers and limits shared by the plugin, the panels and the Host route.
 */

export const PACKAGE_ID = 'dsh-git-sidepanel'
export const NS = 'gitSidepanel'
export const GIT_ID = 'dsh-git-sidepanel/git'
/**
 * Tab kinds are the right Sidebar registry's shared keys, and a kind holds one
 * type per priority band: a second registration for the same kind at the same
 * band is rejected. This plugin and every other sidebar plugin register at that
 * band, so a bare `git` collides with any other Git panel — dsh-better-sidebar
 * registers exactly that kind for its Changes tab — and the loser fails to load.
 * Namespace the kinds with the package id.
 */
export const GIT_KIND = 'dsh-git-sidepanel'
export const GIT_SHORTCUT = 'workspace.git'
export const DIFF_ID = 'dsh-git-sidepanel/diff'
export const DIFF_KIND = 'dsh-git-sidepanel-diff'
export const RPC_PATH = 'api/dsh-git-sidepanel/rpc'
export const POLL_INTERVAL_MS = 5000
/**
 * How often a panel asks the Host whether a watched repository changed. The
 * Host answers from memory, so this only moves two counters over the loopback
 * route; it does not run Git.
 */
export const LIVE_POLL_INTERVAL_MS = 700
/**
 * How often the open Git output card asks for entries it has not seen. The Host
 * answers from its bounded in-memory channel, so this runs no Git command.
 */
export const OUTPUT_POLL_INTERVAL_MS = 1_000
/** Lines the output card keeps in the browser before dropping the oldest. */
export const MAX_OUTPUT_LINES = 2_000
export const MAX_RENDERED_DIFF_LINES = 4000
/** Fallback commit-history bound when a Host does not report its own limit. */
export const MAX_LOADED_HISTORY_COMMITS = 600
/**
 * How long the bottom operation prompt takes to rise into place or to leave,
 * in milliseconds. The stylesheet's motion rules use the same duration, so the
 * leaving card is removed exactly when its animation ends.
 */
export const PROMPT_MOTION_MS = 180
/**
 * How long the commit details view takes to slide in or out, in milliseconds.
 * The stylesheet's motion rules use the same duration, so the leaving view is
 * removed exactly when its animation ends.
 */
export const DETAILS_MOTION_MS = 200
/**
 * How long a split pane takes to fold to or from its collapsed height, in
 * milliseconds. The split stylesheet's transition uses the same duration, and
 * a section keeps its body mounted for it while the pane folds.
 */
export const SPLIT_MOTION_MS = 200
/**
 * How long the toolbar's loading bar stays once it appears, in milliseconds.
 * Work that finishes sooner holds the bar for this minimum, so a quick read
 * does not flash it for a single frame.
 */
export const PROGRESS_MIN_VISIBLE_MS = 500
export const MENU_TARGET = 'gitSidepanelItem'
export const MENU_CONTRIBUTION_ID = 'git-sidepanel.actions'
/**
 * Id of the bundle's row in its loader patch. The Host's settings domain
 * addresses a plugin's configuration form by that row id, so the settings
 * form asks for this namespace.
 */
export const CONFIG_ENTRY_ID = 'git-sidepanel'
/**
 * Key of the legacy row configuration page on DSH's Plugins page: the package
 * name and the row id. Hosts whose bundle page has a Settings tab use
 * `plugins.bundle.settings` instead and never register this fallback.
 */
export const ROW_CONFIG_KEY = `${PACKAGE_ID}#${CONFIG_ENTRY_ID}`

/**
 * Identify one mounted panel with cryptographic randomness, so tabs, frames
 * and remounts cannot collide on a predictable sequence such as
 * `git-panel-1`. The menu commands rely on this id to keep commands addressed
 * to another pane of the same Session out of this one, and the Host keys the
 * live-update subscription by it.
 * @returns the per-panel id used in menu command addressing
 */
export function nextPanelId(): string {
  const source = globalThis.crypto
  if (typeof source?.randomUUID === 'function') return `git-panel-${source.randomUUID()}`
  if (typeof source?.getRandomValues === 'function') {
    const bytes = new Uint8Array(16)
    source.getRandomValues(bytes)
    let token = ''
    for (const byte of bytes) token += byte.toString(16).padStart(2, '0')
    return `git-panel-${token}`
  }
  throw new Error('A secure random source is required to identify a panel.')
}
