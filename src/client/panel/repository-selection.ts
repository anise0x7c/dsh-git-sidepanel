/**
 * Pure selection rules for the multi-select repository list.
 *
 * A plain click replaces the Workspace selection with the clicked repository,
 * Ctrl/Cmd toggles one repository, and Shift selects the inclusive range from
 * the current anchor. The active repository is always one of the selected
 * repositories so the commit graph has a target whenever repositories exist.
 */

/** Resulting repository selection and active repository. */
export interface RepositorySelection {
  /** Canonical roots included in the Workspace view, in display order. */
  readonly repoKeys: readonly string[]
  /** Canonical root of the active repository shown in the graph. */
  readonly activeKey: string
}

/** Pointer or keyboard modifier that selects how a row applies. */
export type SelectionModifier = 'replace' | 'toggle' | 'range'

/**
 * Keep only keys present in the displayed order, preserving that order.
 * @param order - canonical roots in display order.
 * @param keys - selected roots in any order.
 * @returns selected roots in display order.
 */
export function orderedSelection(
  order: readonly string[],
  keys: readonly string[],
): readonly string[] {
  const selected = new Set(keys)
  return order.filter((key) => selected.has(key))
}

/**
 * Selection for a plain activation: only the target repository stays selected.
 * @param key - canonical root of the target repository.
 * @returns the replacement selection.
 */
export function replaceSelection(key: string): RepositorySelection {
  return { repoKeys: [key], activeKey: key }
}

/**
 * Selection for a Ctrl/Cmd activation. The last remaining selected repository
 * cannot be removed, so the Workspace never becomes empty unexpectedly.
 * @param order - canonical roots in display order.
 * @param selectedKeys - currently selected roots.
 * @param activeKey - current active repository root.
 * @param key - toggled repository root.
 * @returns the next selection and active root.
 */
export function toggleSelection(
  order: readonly string[],
  selectedKeys: readonly string[],
  activeKey: string | null,
  key: string,
): RepositorySelection {
  const selected = orderedSelection(order, selectedKeys)
  if (selected.includes(key)) {
    if (selected.length <= 1) {
      return { repoKeys: selected, activeKey: activeKey ?? key }
    }
    const remaining = selected.filter((candidate) => candidate !== key)
    let nextActive: string | null = activeKey
    if (activeKey === key || activeKey === null || !remaining.includes(activeKey)) {
      const index = order.indexOf(key)
      const after = order.findIndex(
        (candidate, position) => position > index && remaining.includes(candidate),
      )
      const before = [...order]
        .map((candidate, position) => ({ candidate, position }))
        .reverse()
        .find(({ candidate, position }) => position < index && remaining.includes(candidate))
      nextActive =
        after >= 0
          ? (order[after] ?? remaining[0] ?? key)
          : (before?.candidate ?? remaining[0] ?? key)
    }
    const fallback = remaining[0] ?? key
    return { repoKeys: remaining, activeKey: nextActive ?? fallback }
  }
  return { repoKeys: orderedSelection(order, [...selected, key]), activeKey: key }
}

/**
 * Selection for a Shift activation: every repository in display order between
 * the anchor and the target inclusive becomes selected.
 * @param order - canonical roots in display order.
 * @param anchorKey - root of the last plain/toggled click, or null.
 * @param key - target repository root.
 * @returns the range selection.
 */
export function rangeSelection(
  order: readonly string[],
  anchorKey: string | null,
  key: string,
): RepositorySelection {
  const target = order.indexOf(key)
  const anchor = anchorKey === null ? -1 : order.indexOf(anchorKey)
  if (target < 0 || anchor < 0) return replaceSelection(key)
  const start = Math.min(anchor, target)
  const end = Math.max(anchor, target)
  return { repoKeys: order.slice(start, end + 1), activeKey: key }
}

/**
 * Normalize a stored selection against the discovered repository order.
 * @param order - canonical roots in display order.
 * @param selectedKeys - stored selected roots.
 * @param activeKey - active repository root, or null.
 * @param fallbackKey - root to use when nothing stored remains valid.
 * @returns normalized selection, or null when no repositories exist.
 */
export function normalizeSelection(
  order: readonly string[],
  selectedKeys: readonly string[],
  activeKey: string | null,
  fallbackKey: string | null = null,
): RepositorySelection | null {
  const selected = orderedSelection(
    order,
    activeKey === null ? selectedKeys : [...selectedKeys, activeKey],
  )
  const first = selected[0]
  if (first !== undefined) {
    const active = activeKey !== null && selected.includes(activeKey) ? activeKey : first
    return { repoKeys: selected, activeKey: active }
  }
  if (fallbackKey !== null && order.includes(fallbackKey)) {
    return { repoKeys: [fallbackKey], activeKey: fallbackKey }
  }
  return null
}
