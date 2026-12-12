/**
 * The change view and display order the Workspace menu keeps in the plugin's
 * profile configuration.
 *
 * Both choices belong to the profile rather than to one browser, one repository
 * or one Session, so they live in the `changes` section of the loader row's
 * configuration and travel through the Host's settings mirror. A composition
 * without that mirror, a profile that refuses a write and a record that names
 * no known view or order all fall back to the flat list in path order, which is
 * what a first opening shows. The two browser keys an earlier release wrote are
 * imported once into a profile that records nothing yet, and then removed.
 */
import type { ChangeSort, ChangeView } from '../types/domain.ts'
import type { ConfigForm, ConfigFormOp } from '../types/dsh.ts'

/** Configuration section the two choices live in. */
export const CHANGE_PREFERENCE_SECTION = 'changes'

/** Browser key an earlier release stored the file view under. */
export const LEGACY_CHANGE_VIEW_KEY = 'dsh-git-sidepanel:change-view'

/** Browser key an earlier release stored the display order under. */
export const LEGACY_CHANGE_SORT_KEY = 'dsh-git-sidepanel:change-sort'

/** File view and display order the change groups render with. */
export interface ChangePreference {
  /** File view every group renders. */
  readonly view: ChangeView
  /** Display order every group renders. */
  readonly sort: ChangeSort
}

/** Choices a profile without a usable record opens with. */
export const CHANGE_PREFERENCE_DEFAULTS: ChangePreference = { view: 'list', sort: 'path' }

const VIEWS: readonly ChangeView[] = ['list', 'tree']
const SORTS: readonly ChangeSort[] = ['path', 'name', 'status']

/**
 * Read one enumerated field.
 * @param value - untrusted value.
 * @param allowed - accepted members.
 * @param fallback - member used for anything else.
 * @returns the member `value` names, or `fallback`.
 */
function memberOf<Value extends string>(
  value: unknown,
  allowed: readonly Value[],
  fallback: Value,
): Value {
  return typeof value === 'string' && (allowed as readonly string[]).includes(value)
    ? (value as Value)
    : fallback
}

/**
 * Complete one preference from a namespace value.
 * @param value - namespace value the mirror projects, or anything else.
 * @returns complete preference; unknown members fall back to their default.
 */
export function readChangePreference(value: unknown): ChangePreference {
  if (value === null || typeof value !== 'object') return { ...CHANGE_PREFERENCE_DEFAULTS }
  const section = (value as { readonly changes?: unknown }).changes
  if (section === null || typeof section !== 'object') return { ...CHANGE_PREFERENCE_DEFAULTS }
  const candidate = section as Partial<Record<keyof ChangePreference, unknown>>
  return {
    view: memberOf(candidate.view, VIEWS, CHANGE_PREFERENCE_DEFAULTS.view),
    sort: memberOf(candidate.sort, SORTS, CHANGE_PREFERENCE_DEFAULTS.sort),
  }
}

/**
 * Whether the profile's own layer records the section, as opposed to inheriting
 * it from a higher layer or from the schema's defaults.
 * @param user - raw user layer the mirror projects.
 * @returns true when the profile writes the section itself.
 */
export function recordsPreference(user: unknown): boolean {
  return user !== null && typeof user === 'object' && Object.hasOwn(user, CHANGE_PREFERENCE_SECTION)
}

/**
 * Describe the edits that store one choice.
 * @param change - fields the user chose; an absent field is left alone.
 * @returns one `set` operation per chosen field; empty when nothing was chosen.
 */
export function preferenceOperations(change: Partial<ChangePreference>): ConfigFormOp[] {
  const operations: ConfigFormOp[] = []
  if (change.view !== undefined)
    operations.push({ op: 'set', path: [CHANGE_PREFERENCE_SECTION, 'view'], value: change.view })
  if (change.sort !== undefined)
    operations.push({ op: 'set', path: [CHANGE_PREFERENCE_SECTION, 'sort'], value: change.sort })
  return operations
}

/**
 * The page's own storage, when it exposes one.
 *
 * Access is guarded because a privacy mode can throw on the property read
 * itself, not only on the item access. It is read only to import what an
 * earlier release remembered; nothing writes to it any more.
 * @returns the browser storage, or undefined outside a Web page.
 */
export function browserStorage(): Storage | undefined {
  try {
    return typeof localStorage === 'undefined' ? undefined : localStorage
  } catch (error) {
    // A privacy mode can refuse the property read itself; the panel still works
    // with the profile's record, but the reason should be readable in the console.
    console.warn('[git-sidepanel] browser storage is unavailable', error)
    return undefined
  }
}

/**
 * Read the choices an earlier release left in browser storage.
 * @param storage - storage to read, defaulting to the page's.
 * @returns the remembered fields; anything unusable or unreadable is absent.
 */
export function readLegacyPreference(
  storage: Storage | undefined = browserStorage(),
): Partial<ChangePreference> {
  try {
    const view = storage?.getItem(LEGACY_CHANGE_VIEW_KEY)
    const sort = storage?.getItem(LEGACY_CHANGE_SORT_KEY)
    return {
      ...(VIEWS.includes(view as ChangeView) ? { view: view as ChangeView } : {}),
      ...(SORTS.includes(sort as ChangeSort) ? { sort: sort as ChangeSort } : {}),
    }
  } catch (error) {
    console.warn('[git-sidepanel] the remembered change view could not be read', error)
    return {}
  }
}

/**
 * Drop the two keys an earlier release wrote, once the profile holds the
 * choices.
 * @param storage - storage to clear, defaulting to the page's.
 */
export function clearLegacyPreference(storage: Storage | undefined = browserStorage()): void {
  try {
    storage?.removeItem(LEGACY_CHANGE_VIEW_KEY)
    storage?.removeItem(LEGACY_CHANGE_SORT_KEY)
  } catch (error) {
    // The profile already holds the choices; a stale key only costs one more
    // import attempt, which finds the section recorded and clears it again.
    console.warn('[git-sidepanel] the remembered change view could not be cleared', error)
  }
}

/** What the panel reads about the profile's record. */
export interface ChangePreferenceSnapshot {
  /** `loading` until the mirror answers, `ready` while it stands, `unavailable` without one. */
  readonly status: 'loading' | 'ready' | 'unavailable'
  /** Whether the Host document accepts writes. */
  readonly writable: boolean
  /** Whether the profile's own layer records the section. */
  readonly recorded: boolean
  /** Choices the profile holds, completed with the defaults. */
  readonly preference: ChangePreference
}

/** The profile record every mounted panel reads and writes. */
export interface ChangePreferenceSource {
  /** Follow one settings form, or none when the settings domain goes away. */
  readonly attach: (form: ConfigForm<unknown> | undefined) => void
  /** Read the current snapshot, which keeps its reference until the next change. */
  readonly getSnapshot: () => ChangePreferenceSnapshot
  /** Observe snapshot replacements. */
  readonly subscribe: (listener: () => void) => () => void
  /** Store one choice; resolves false when the profile could not take it. */
  readonly write: (change: Partial<ChangePreference>) => Promise<boolean>
}

/** What a panel reads while no settings form is attached. */
const UNAVAILABLE: ChangePreferenceSnapshot = {
  status: 'unavailable',
  writable: false,
  recorded: false,
  preference: CHANGE_PREFERENCE_DEFAULTS,
}

/**
 * Project one form's snapshot.
 * @param form - attached settings form, if any.
 * @returns the snapshot the panel reads.
 */
function snapshotOf(form: ConfigForm<unknown> | undefined): ChangePreferenceSnapshot {
  if (form === undefined) return UNAVAILABLE
  const current = form.getSnapshot()
  return {
    status: current.status,
    writable: current.writable,
    recorded: recordsPreference(current.user),
    preference: readChangePreference(current.value),
  }
}

/**
 * Compare two snapshots field by field.
 * @param left - one snapshot.
 * @param right - the other.
 * @returns true when the panel would read the same thing.
 */
function sameSnapshot(left: ChangePreferenceSnapshot, right: ChangePreferenceSnapshot): boolean {
  return (
    left.status === right.status &&
    left.writable === right.writable &&
    left.recorded === right.recorded &&
    left.preference.view === right.preference.view &&
    left.preference.sort === right.preference.sort
  )
}

/**
 * Create the profile record the panels share.
 *
 * One source belongs to one plugin lifetime: attaching a form subscribes to it,
 * detaching stops the subscription, and the first ready snapshot of each form
 * is the one chance to import what an earlier release left in browser storage.
 * @returns the source the panel's view hook reads and writes.
 */
export function createChangePreferenceSource(): ChangePreferenceSource {
  const listeners = new Set<() => void>()
  let form: ConfigForm<unknown> | undefined
  let unsubscribe: (() => void) | undefined
  let imported = false
  let snapshot: ChangePreferenceSnapshot = UNAVAILABLE

  const publish = (): void => {
    const next = snapshotOf(form)
    if (sameSnapshot(snapshot, next)) return
    snapshot = next
    for (const listener of [...listeners]) listener()
  }

  const importLegacy = (): void => {
    if (imported || form === undefined) return
    const current = form.getSnapshot()
    if (current.status !== 'ready') return
    imported = true
    const storage = browserStorage()
    if (storage === undefined) return
    // A profile that already records the section wins; the stale keys only go.
    if (recordsPreference(current.user)) {
      clearLegacyPreference(storage)
      return
    }
    const operations = preferenceOperations(readLegacyPreference(storage))
    if (operations.length === 0) return
    // No expected revision: the mirror fences the write with the newest one it
    // knows, so a settings-page save that is still crossing the wire cannot
    // make the import look stale.
    void form.mutate(operations).then(
      (accepted) => {
        if (accepted) clearLegacyPreference(storage)
      },
      (error) => {
        console.warn('[git-sidepanel] the remembered change view could not be imported', error)
      },
    )
  }

  return {
    attach(next) {
      if (next === form) return
      unsubscribe?.()
      form = next
      unsubscribe = form?.subscribe(() => {
        publish()
        importLegacy()
      })
      imported = false
      publish()
      importLegacy()
    },
    getSnapshot: () => snapshot,
    subscribe(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    async write(change) {
      if (form === undefined) {
        console.warn('[git-sidepanel] the chosen change view could not be remembered')
        return false
      }
      if (form.getSnapshot().status !== 'ready') {
        console.warn('[git-sidepanel] the chosen change view could not be remembered')
        return false
      }
      // The mirror fences the write with the newest revision it knows, so two
      // quick choices queue behind each other instead of refusing the second.
      return form.mutate(preferenceOperations(change))
    },
  }
}
