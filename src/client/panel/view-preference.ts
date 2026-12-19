/**
 * Which top-level section partitions a panel shows, stored in the plugin's
 * profile configuration.
 *
 * The three booleans live in the `views` section of the loader row's
 * configuration and travel through the Host's settings mirror, so every panel
 * in the profile follows a change immediately. A panel without that mirror
 * still toggles its own sections locally.
 */
import type { ConfigForm, ConfigFormOp } from '../types/dsh.ts'

/** Configuration section the three view flags live in. */
export const VIEW_PREFERENCE_SECTION = 'views'

/** Visibility of the three fixed-order panel partitions. */
export interface ViewPreference {
  /** Show the Repositories partition and enable descendant discovery. */
  readonly repositories: boolean
  /** Show the Workspace partition. */
  readonly workspace: boolean
  /** Show the Commit graph partition. */
  readonly graph: boolean
}

/** One selectable partition name. */
export type ViewName = keyof ViewPreference

/** Partition order in the menu, the panel and the stored shape. */
export const VIEW_ORDER: readonly ViewName[] = ['repositories', 'workspace', 'graph']

/** Choices a profile without a usable record opens with. */
export const VIEW_PREFERENCE_DEFAULTS: ViewPreference = {
  repositories: false,
  workspace: true,
  graph: true,
}

/**
 * Complete one preference from a namespace value.
 * @param value - namespace value the mirror projects, or anything else.
 * @returns complete preference; unknown or non-boolean members fall back.
 */
export function readViewPreference(value: unknown): ViewPreference {
  if (value === null || typeof value !== 'object') return { ...VIEW_PREFERENCE_DEFAULTS }
  const section = (value as { readonly views?: unknown }).views
  if (section === null || typeof section !== 'object') return { ...VIEW_PREFERENCE_DEFAULTS }
  const candidate = section as Partial<Record<ViewName, unknown>>
  return {
    repositories:
      typeof candidate.repositories === 'boolean'
        ? candidate.repositories
        : VIEW_PREFERENCE_DEFAULTS.repositories,
    workspace:
      typeof candidate.workspace === 'boolean'
        ? candidate.workspace
        : VIEW_PREFERENCE_DEFAULTS.workspace,
    graph: typeof candidate.graph === 'boolean' ? candidate.graph : VIEW_PREFERENCE_DEFAULTS.graph,
  }
}

/**
 * Describe the edits that store one or more views.
 * @param change - fields the user chose; absent fields stay unchanged.
 * @returns one `set` operation per chosen field.
 */
export function viewOperations(change: Partial<ViewPreference>): ConfigFormOp[] {
  const operations: ConfigFormOp[] = []
  for (const name of VIEW_ORDER) {
    const value = change[name]
    if (value !== undefined) {
      operations.push({ op: 'set', path: [VIEW_PREFERENCE_SECTION, name], value })
    }
  }
  return operations
}

/** What a panel reads about the profile's record. */
export interface ViewPreferenceSnapshot {
  /** `loading` until the mirror answers, `ready` while it stands, `unavailable` without one. */
  readonly status: 'loading' | 'ready' | 'unavailable'
  /** Whether the Host document accepts writes. */
  readonly writable: boolean
  /** Preferences the profile holds, completed with the defaults. */
  readonly preference: ViewPreference
}

/** The profile record every mounted panel reads and writes. */
export interface ViewPreferenceSource {
  /** Follow one settings form, or none when the settings domain goes away. */
  readonly attach: (form: ConfigForm<unknown> | undefined) => void
  /** Read the current snapshot, which keeps its reference until the next change. */
  readonly getSnapshot: () => ViewPreferenceSnapshot
  /** Observe snapshot replacements. */
  readonly subscribe: (listener: () => void) => () => void
  /** Store one choice; resolves false when the profile could not take it. */
  readonly write: (change: Partial<ViewPreference>) => Promise<boolean>
}

/** What a panel reads while no settings form is attached. */
const UNAVAILABLE: ViewPreferenceSnapshot = {
  status: 'unavailable',
  writable: false,
  preference: VIEW_PREFERENCE_DEFAULTS,
}

/**
 * Project one form's snapshot.
 * @param form - attached settings form, if any.
 * @returns the snapshot the panel reads.
 */
function snapshotOf(form: ConfigForm<unknown> | undefined): ViewPreferenceSnapshot {
  if (form === undefined) return UNAVAILABLE
  const current = form.getSnapshot()
  return {
    status: current.status,
    writable: current.writable,
    preference: readViewPreference(current.value),
  }
}

/**
 * Compare two snapshots field by field.
 * @param left - one snapshot.
 * @param right - the other.
 * @returns true when the panel would read the same thing.
 */
function sameSnapshot(left: ViewPreferenceSnapshot, right: ViewPreferenceSnapshot): boolean {
  return (
    left.status === right.status &&
    left.writable === right.writable &&
    left.preference.repositories === right.preference.repositories &&
    left.preference.workspace === right.preference.workspace &&
    left.preference.graph === right.preference.graph
  )
}

/**
 * Create the profile record the panels share.
 * @returns the source the panel's views hook reads and writes.
 */
export function createViewPreferenceSource(): ViewPreferenceSource {
  const listeners = new Set<() => void>()
  let form: ConfigForm<unknown> | undefined
  let unsubscribe: (() => void) | undefined
  let snapshot: ViewPreferenceSnapshot = UNAVAILABLE

  const publish = (): void => {
    const next = snapshotOf(form)
    if (sameSnapshot(snapshot, next)) return
    snapshot = next
    for (const listener of [...listeners]) listener()
  }

  return {
    attach(next) {
      if (next === form) return
      unsubscribe?.()
      form = next
      unsubscribe = form?.subscribe(publish)
      publish()
    },
    getSnapshot: () => snapshot,
    subscribe(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    async write(change) {
      if (form === undefined || form.getSnapshot().status !== 'ready') return false
      try {
        return await form.mutate(viewOperations(change))
      } catch (error) {
        console.warn('[git-sidepanel] the chosen view visibility could not be remembered', error)
        return false
      }
    },
  }
}
