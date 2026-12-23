/**
 * Per-panel menu wiring: the Host command caller, the shared context-menu
 * trigger binding, the per-panel id, the captured-target builders and the refs
 * the panel hooks share. Pure factories and small hooks only; no Host calls
 * happen here.
 */

import type { MutableRefObject } from 'react'
import { useEffect, useMemo, useRef } from 'react'
import { nextPanelId } from '../constants.ts'
import { createCaller } from '../data/caller.ts'
import { parseRefs } from '../git/format.ts'
import type {
  MenuTarget,
  MenuTargetDetail,
  MenuTargetKind,
  MenuTriggerFactory,
} from '../menu/trigger.ts'
import { bindMenuTrigger, menuTarget } from '../menu/trigger.ts'
import type { CommitSummary, SessionCall } from '../types/domain.ts'
import type { UseContextMenu } from '../types/dsh.ts'

/** Wiring one panel derives from its Session and slot hook. */
export interface PanelMenu {
  /** Session-addressed RPC caller. */
  readonly call: SessionCall
  /** Host context-menu trigger binding, or null when menus are unavailable. */
  readonly menuTrigger: MenuTriggerFactory | null
  /** Per-panel id used to keep menu commands scoped to this panel. */
  readonly panelId: string
}

/** RPC caller plus context-menu binding shared by the panel and diff tabs. */
export interface PanelWiring {
  /** Session-addressed RPC caller. */
  readonly call: SessionCall
  /** Host context-menu trigger binding, or null when menus are unavailable. */
  readonly menuTrigger: MenuTriggerFactory | null
}

/**
 * Build the Session-addressed caller and context-menu binding without allocating a
 * panel id. A tab without a usable Session id gets no menu trigger.
 * @param options - wiring inputs.
 * @returns caller and trigger binding.
 */
export function usePanelWiring(options: {
  readonly sessionId: string
  readonly useContextMenu?: UseContextMenu | undefined
}): PanelWiring {
  const { sessionId, useContextMenu } = options
  const call = useMemo(() => createCaller(sessionId), [sessionId])
  const menuTrigger = useMemo(
    () =>
      typeof sessionId === 'string' && sessionId !== '' ? bindMenuTrigger(useContextMenu) : null,
    [useContextMenu, sessionId],
  )
  return { call, menuTrigger }
}

/**
 * Build the panel's RPC caller, its context-menu binding and its panel id.
 * @param options - wiring inputs.
 * @returns wiring used by the panel and handed to the hooks that need it.
 */
export function usePanelMenu(options: {
  readonly sessionId: string
  readonly useContextMenu?: UseContextMenu | undefined
}): PanelMenu {
  const wiring = usePanelWiring(options)
  const panelId = useMemo(() => nextPanelId(), [])
  return { ...wiring, panelId }
}

/** Refs shared by the panel hooks. */
export interface PanelRefs {
  /** Whether the panel is still mounted. */
  readonly mounted: MutableRefObject<boolean>
  /** Toolbar picker trigger, restored when its floating panel closes. */
  readonly pickerTrigger: MutableRefObject<HTMLButtonElement | null>
}

/**
 * Refs shared by the panel hooks. They let the async loaders, the 5 s poll and
 * the menu commands read the newest state without re-subscribing effects.
 * @returns refs handed to the hooks.
 */
export function usePanelRefs(): PanelRefs {
  const mounted = useRef(true)
  const pickerTrigger = useRef<HTMLButtonElement | null>(null)
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])
  return useMemo(
    () => ({ mounted, pickerTrigger }),
    // Every field is a stable ref, so the identity stays stable.
    [],
  )
}

/** Builders for the captured menu targets of one panel render. */
export interface MenuTargetFactories {
  /** Build a group-header target. */
  readonly sectionTarget: (section: string, repoKey?: string) => MenuTarget
  /** Build a commit-row target. */
  readonly commitTarget: (commit: Pick<CommitSummary, 'oid' | 'subject' | 'refs'>) => MenuTarget
  /** Build a row target for one row family. */
  readonly rowTarget: (kind: MenuTargetKind, detail: MenuTargetDetail) => MenuTarget
}

/**
 * Build the menu target factories for the current panel state. Each factory
 * returns the `{ kind, value }` wrapper the host trigger captures; the shared
 * registry later resolves the contribution with the captured value only.
 * @param options - target inputs.
 * @returns factories for the panel's rows and sections.
 */
export function createMenuTargets(options: {
  readonly sessionId: string
  readonly panelId: string
  readonly busy: string | null
  readonly cwd?: string
  readonly cwdFor?: (repoKey: string) => string | undefined
}): MenuTargetFactories {
  const { sessionId, panelId, busy, cwd, cwdFor } = options
  return {
    sectionTarget: (section, repoKey) =>
      menuTarget(sessionId, 'section', {
        section,
        ...(repoKey === undefined ? {} : { repoKey }),
        busy: busy !== null,
        panelId,
      }),
    commitTarget: (commit) =>
      menuTarget(sessionId, 'commit', {
        oid: commit.oid,
        subject: commit.subject,
        branchHeads: parseRefs(commit.refs)
          .filter((ref) => ref.kind === 'head' || ref.kind === 'branch')
          .map((ref) => ({ name: ref.name, current: ref.kind === 'head' }))
          .sort((left, right) => (left.name < right.name ? -1 : left.name > right.name ? 1 : 0)),
        panelId,
        busy: busy !== null,
      }),
    rowTarget: (kind, detail) => {
      // The builder replaces any `cwd` carried by the detail, even with none:
      // the panel's repository root is the copy-path base for every row.
      const fields = { ...detail }
      delete fields.cwd
      const targetCwd =
        typeof fields.repoKey === 'string' && cwdFor !== undefined ? cwdFor(fields.repoKey) : cwd
      return menuTarget(sessionId, kind, {
        ...fields,
        ...(targetCwd === undefined ? {} : { cwd: targetCwd }),
        busy: busy !== null,
        panelId,
      })
    },
  }
}
