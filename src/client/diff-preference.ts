/**
 * Whether diff tabs wrap long lines, stored in the plugin's profile
 * configuration.
 *
 * The flag lives in the `diff` section of the loader row's configuration and
 * travels through the Host's settings mirror, so every open diff tab follows a
 * saved change immediately. Without that mirror the diff keeps its horizontal
 * scrolling default. The module stays outside the lazy diff directory because
 * the entry owns the shared preference source and the settings chunk writes
 * the same section.
 */
import type { ConfigForm } from './types/dsh.ts'

/** Configuration section the diff preferences live in. */
export const DIFF_PREFERENCE_SECTION = 'diff'

/** Display preferences of the diff tab. */
export interface DiffPreference {
  /** Wrap lines wider than the pane instead of scrolling horizontally. */
  readonly lineWrap: boolean
}

/** Choices a profile without a usable record opens with. */
export const DIFF_PREFERENCE_DEFAULTS: DiffPreference = { lineWrap: false }

/**
 * Complete one preference from a namespace value.
 * @param value - namespace value the mirror projects, or anything else.
 * @returns complete preference; an unknown member falls back to its default.
 */
export function readDiffPreference(value: unknown): DiffPreference {
  if (value === null || typeof value !== 'object') return { ...DIFF_PREFERENCE_DEFAULTS }
  const section = (value as { readonly diff?: unknown }).diff
  if (section === null || typeof section !== 'object') return { ...DIFF_PREFERENCE_DEFAULTS }
  const candidate = section as Partial<Record<keyof DiffPreference, unknown>>
  return {
    lineWrap:
      typeof candidate.lineWrap === 'boolean'
        ? candidate.lineWrap
        : DIFF_PREFERENCE_DEFAULTS.lineWrap,
  }
}

/** What a diff tab reads about the profile's record. */
export interface DiffPreferenceSnapshot {
  /** `loading` until the mirror answers, `ready` while it stands, `unavailable` without one. */
  readonly status: 'loading' | 'ready' | 'unavailable'
  /** Preferences the profile holds, completed with the defaults. */
  readonly preference: DiffPreference
}

/** The profile record every mounted diff tab reads. */
export interface DiffPreferenceSource {
  /** Follow one settings form, or none when the settings domain goes away. */
  readonly attach: (form: ConfigForm<unknown> | undefined) => void
  /** Read the current snapshot, which keeps its reference until the next change. */
  readonly getSnapshot: () => DiffPreferenceSnapshot
  /** Observe snapshot replacements. */
  readonly subscribe: (listener: () => void) => () => void
}

/** What a diff tab reads while no settings form is attached. */
const UNAVAILABLE: DiffPreferenceSnapshot = {
  status: 'unavailable',
  preference: DIFF_PREFERENCE_DEFAULTS,
}

/**
 * Project one form's snapshot.
 * @param form - attached settings form, if any.
 * @returns the snapshot the diff tab reads.
 */
function snapshotOf(form: ConfigForm<unknown> | undefined): DiffPreferenceSnapshot {
  if (form === undefined) return UNAVAILABLE
  const current = form.getSnapshot()
  return {
    status: current.status,
    preference: readDiffPreference(current.value),
  }
}

/**
 * Compare two snapshots field by field.
 * @param left - one snapshot.
 * @param right - the other.
 * @returns true when the diff tab would read the same thing.
 */
function sameSnapshot(left: DiffPreferenceSnapshot, right: DiffPreferenceSnapshot): boolean {
  return left.status === right.status && left.preference.lineWrap === right.preference.lineWrap
}

/**
 * Create the profile record the diff tabs share.
 * @returns the source the diff panel subscribes to for line wrapping.
 */
export function createDiffPreferenceSource(): DiffPreferenceSource {
  const listeners = new Set<() => void>()
  let form: ConfigForm<unknown> | undefined
  let unsubscribe: (() => void) | undefined
  let snapshot: DiffPreferenceSnapshot = UNAVAILABLE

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
  }
}
