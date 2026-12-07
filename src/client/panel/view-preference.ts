/**
 * The change view and display order the Workspace menu remembers between panel
 * openings.
 *
 * The choice belongs to the GUI rather than to one repository or one Session,
 * so it lives in browser storage. A page that provides no storage, a storage
 * that refuses access or a record that names no known view or order all fall
 * back to the flat list in path order, which is what a first opening shows.
 */
import type { ChangeSort, ChangeView } from '../types/domain.ts'

/** Storage key that holds the remembered view. */
export const CHANGE_VIEW_STORAGE_KEY = 'dsh-git-sidepanel:change-view'

/** Storage key that holds the remembered change order. */
export const CHANGE_SORT_STORAGE_KEY = 'dsh-git-sidepanel:change-sort'

/**
 * The page's own storage, when it exposes one.
 *
 * Access is guarded because a privacy mode can throw on the property read
 * itself, not only on the item access.
 * @returns the browser storage, or undefined outside a Web page.
 */
export function changeViewStorage(): Storage | undefined {
  try {
    return typeof localStorage === 'undefined' ? undefined : localStorage
  } catch (error) {
    // A privacy mode can refuse the property read itself; the panel still works
    // with the flat list, but the reason should be readable in the console.
    console.warn('[git-sidepanel] browser storage is unavailable', error)
    return undefined
  }
}

/**
 * Read the remembered change view.
 * @param storage - storage to read, defaulting to the page's.
 * @returns the remembered view, or the flat list when nothing usable is stored.
 */
export function readChangeView(storage: Storage | undefined = changeViewStorage()): ChangeView {
  try {
    return storage?.getItem(CHANGE_VIEW_STORAGE_KEY) === 'tree' ? 'tree' : 'list'
  } catch (error) {
    console.warn('[git-sidepanel] the remembered change view could not be read', error)
    return 'list'
  }
}

/**
 * Remember one change view.
 *
 * A storage that refuses the write (private mode, a full quota) keeps the
 * choice for the mounted panel only; the next opening falls back to the list.
 * @param view - view the user chose.
 * @param storage - storage to write, defaulting to the page's.
 */
export function writeChangeView(
  view: ChangeView,
  storage: Storage | undefined = changeViewStorage(),
): void {
  try {
    storage?.setItem(CHANGE_VIEW_STORAGE_KEY, view)
  } catch (error) {
    // The choice still applies to this panel; only the memory of it is lost.
    console.warn('[git-sidepanel] the chosen change view could not be remembered', error)
  }
}

/**
 * Read the remembered change order.
 * @param storage - storage to read, defaulting to the page's.
 * @returns the remembered order, or the path order when nothing usable is
 * stored.
 */
export function readChangeSort(storage: Storage | undefined = changeViewStorage()): ChangeSort {
  try {
    const stored = storage?.getItem(CHANGE_SORT_STORAGE_KEY)
    return stored === 'name' || stored === 'status' ? stored : 'path'
  } catch (error) {
    console.warn('[git-sidepanel] the remembered change order could not be read', error)
    return 'path'
  }
}

/**
 * Remember one change order.
 *
 * A storage that refuses the write (private mode, a full quota) keeps the
 * choice for the mounted panel only; the next opening falls back to the path
 * order.
 * @param sort - order the user chose.
 * @param storage - storage to write, defaulting to the page's.
 */
export function writeChangeSort(
  sort: ChangeSort,
  storage: Storage | undefined = changeViewStorage(),
): void {
  try {
    storage?.setItem(CHANGE_SORT_STORAGE_KEY, sort)
  } catch (error) {
    // The choice still applies to this panel; only the memory of it is lost.
    console.warn('[git-sidepanel] the chosen change order could not be remembered', error)
  }
}
