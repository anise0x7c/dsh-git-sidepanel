/**
 * The Repositories partition: the discovered repositories, their selection
 * state, truncation and failure notes, and the switch into one repository.
 */

import * as React from 'react'
import { errorText } from '../../git/format.ts'
import { buildRepositoryTree } from '../../git/repository-tree.ts'
import controls from '../../styles/controls.module.css'
import states from '../../styles/states.module.css'
import type { Failure, RepositoryEntry } from '../../types/domain.ts'
import type { LocaleBinder } from '../../types/dsh.ts'
import type { RepositoryRowSyncState } from '../hooks/useRepositorySyncStates.ts'
import { IndentGuidesProvider } from '../IndentGuides.tsx'
import { indentForLevel, ROW_BASE_INSET } from '../indent.ts'
import {
  rangeSelection,
  replaceSelection,
  type SelectionModifier,
  toggleSelection,
} from '../repository-selection.ts'
import { selectedRepositoryAncestors } from '../repository-tree-state.ts'
import { Section } from '../Section.tsx'
import classes from './RepositoriesSection.module.css'
import { RepositoryTreeRow } from './RepositoryTreeRow.tsx'

/** Square side of the disclosure control, matching the shared row height. */
const REPO_DISCLOSURE_SIZE = 22
/** Gap between a disclosure control and the row's content. */
const REPO_DISCLOSURE_GAP = 2

/** Props of the Repositories partition. */
export interface RepositoriesSectionProps {
  /** Locale binder. */
  readonly t: LocaleBinder
  /** Whether the partition is shown; hidden keeps its DOM and scroll state. */
  readonly visible: boolean
  /** Whether the section body is expanded. */
  readonly open: boolean
  /** Toggle the section. */
  readonly onToggle: () => void
  /** Discovered repositories in relative-path order. */
  readonly repositories: readonly RepositoryEntry[]
  /** Selected Host-assigned identity, or null. */
  readonly selectedRepoId: string | null
  /** Canonical roots included in the Workspace view. */
  readonly selectedKeys: readonly string[]
  /** Whether discovery is running. */
  readonly loading: boolean
  /** Failed discovery request, if any. */
  readonly failure: Failure | null
  /** Whether a discovery limit truncated the list. */
  readonly truncated: boolean
  /** Whether a write is running and switching is unavailable. */
  readonly busy: boolean
  /** Whether the selected repository's actions menu is open. */
  readonly menuOpen: boolean
  /** Adaptive sync or publish action and divergence keyed by repository identity. */
  readonly syncActions: ReadonlyMap<string, RepositoryRowSyncState>
  /** Menu rows for the selected repository, shown while its menu is open. */
  readonly menuContent?: React.ReactNode
  /** Apply one multi-selection and its active repository. */
  readonly onSelection: (repoKeys: readonly string[], activeKey: string) => void
  /** Run the adaptive sync or publish action for one repository. */
  readonly onSync: (repoId: string) => void
  /** Open or close one repository's actions menu. */
  readonly onToggleMenu: (repoId: string, open: boolean) => void
  /** Retry discovery. */
  readonly onRetry: () => void
}

/**
 * Render the Repositories partition.
 * @param props - discovery state and handlers.
 * @returns the partition element.
 */
export function RepositoriesSection(props: RepositoriesSectionProps): React.ReactElement {
  const t = props.t
  // Collapse state follows the stable repository root, so rediscovering the
  // same canonical root after a plugin restart keeps every disclosure where
  // the user left it.
  const [collapsedRoots, setCollapsedRoots] = React.useState<ReadonlySet<string>>(() => new Set())
  const [activeRepoId, setActiveRepoId] = React.useState<string | null>(props.selectedRepoId)
  const anchorRef = React.useRef<string | null>(null)
  const viewRef = React.useRef<HTMLDivElement | null>(null)
  const selectedKeySet = new Set(props.selectedKeys)
  const rowRefs = React.useRef<Map<string, HTMLButtonElement>>(new Map())
  const containsSession = props.repositories.some((entry) => entry.containsSession)
  const lockedRepoIds = selectedRepositoryAncestors(props.repositories, props.selectedRepoId)
  const lockedExpanded = new Set(
    props.repositories
      .filter((entry) => lockedRepoIds.has(entry.repoId))
      .map((entry) => entry.root),
  )
  const ancestorKey = [...lockedExpanded].sort().join('\u0000')
  React.useEffect(() => {
    if (ancestorKey === '') return
    setCollapsedRoots((current) => {
      const next = new Set(current)
      let changed = false
      for (const root of ancestorKey.split('\u0000')) {
        if (!next.delete(root)) continue
        changed = true
      }
      return changed ? next : current
    })
  }, [ancestorKey])
  React.useEffect(() => {
    if (props.selectedRepoId !== null) setActiveRepoId(props.selectedRepoId)
  }, [props.selectedRepoId])
  const effectiveCollapsed = new Set(
    [...collapsedRoots].filter((root) => !lockedExpanded.has(root)),
  )
  const collapsedRepoIds = new Set(
    props.repositories
      .filter((entry) => effectiveCollapsed.has(entry.root))
      .map((entry) => entry.repoId),
  )
  const rows = buildRepositoryTree(props.repositories, { collapsed: collapsedRepoIds })
  const repositoryScopes: (readonly string[])[] = []
  const repositoryAncestors: string[] = []
  for (const row of rows) {
    repositoryAncestors.length = row.depth
    repositoryScopes.push([...repositoryAncestors])
    repositoryAncestors[row.depth] = `repository:${row.entry.repoId}`
  }
  const activeKey =
    props.repositories.find((entry) => entry.repoId === props.selectedRepoId)?.root ?? null
  const activeId =
    rows.find((row) => row.entry.repoId === activeRepoId) !== undefined
      ? activeRepoId
      : rows.find((row) => row.entry.repoId === props.selectedRepoId) !== undefined
        ? props.selectedRepoId
        : (rows[0]?.entry.repoId ?? null)
  // Repository rows reserve the disclosure column and sit one header level
  // below the section title, matching a repository header in the Workspace.
  const rowInset = ROW_BASE_INSET + indentForLevel(1) + REPO_DISCLOSURE_SIZE
  const disclosureInset = rowInset - REPO_DISCLOSURE_SIZE - REPO_DISCLOSURE_GAP
  const noteIndent = ROW_BASE_INSET + indentForLevel(1)
  const toggleCollapsed = (repoId: string): void => {
    const entry = props.repositories.find((candidate) => candidate.repoId === repoId)
    if (entry === undefined) return
    const root = entry.root
    // A collapsed ancestor must not hide the selected repository.
    if (lockedExpanded.has(root)) return
    setCollapsedRoots((current) => {
      const next = new Set(current)
      if (next.has(root)) next.delete(root)
      else next.add(root)
      return next
    })
  }
  const moveActive = (repoId: string | null): void => {
    if (repoId === null) return
    setActiveRepoId(repoId)
    rowRefs.current.get(repoId)?.focus()
  }
  const registerRow = (repoId: string, node: HTMLButtonElement | null): void => {
    if (node === null) rowRefs.current.delete(repoId)
    else rowRefs.current.set(repoId, node)
  }
  const selectRows = (repoId: string, modifier: SelectionModifier): void => {
    if (props.busy) return
    const root = props.repositories.find((entry) => entry.repoId === repoId)?.root
    if (root === undefined) return
    const visibleOrder = rows.map((row) => row.entry.root)
    const allOrder = props.repositories.map((entry) => entry.root)
    const next =
      modifier === 'range'
        ? rangeSelection(visibleOrder, anchorRef.current, root)
        : modifier === 'toggle'
          ? toggleSelection(allOrder, props.selectedKeys, activeKey, root)
          : replaceSelection(root)
    if (modifier !== 'range') anchorRef.current = root
    props.onSelection(next.repoKeys, next.activeKey)
  }
  return (
    <IndentGuidesProvider containerRef={viewRef}>
      <div
        ref={viewRef}
        className={props.visible ? classes.repositoriesView : classes.repositoriesHidden}
        {...(props.visible ? {} : { 'aria-hidden': 'true' })}
        {...(props.visible ? {} : { 'data-view-hidden': 'true' })}
      >
        <Section
          id='repositories'
          title={t('sections.repositories')}
          open={props.open}
          count={props.repositories.length}
          onToggle={props.onToggle}
        >
          <div className={classes.repoBody}>
            {props.failure === null ? null : (
              <div className={states.note} style={{ paddingLeft: `${noteIndent}px` }}>
                {errorText(t, props.failure)}{' '}
                <button type='button' className={controls.linkBtn} onClick={props.onRetry}>
                  {t('retry')}
                </button>
              </div>
            )}
            {props.loading && props.repositories.length === 0 && props.failure === null ? (
              <div className={states.note} style={{ paddingLeft: `${noteIndent}px` }}>
                {t('repositories.loading')}
              </div>
            ) : null}
            {props.repositories.length > 0 && !containsSession ? (
              <div className={states.note} style={{ paddingLeft: `${noteIndent}px` }}>
                {t('repositories.discovered', { n: props.repositories.length })}
              </div>
            ) : null}
            {props.truncated ? (
              <div className={states.note} style={{ paddingLeft: `${noteIndent}px` }}>
                {t('repositories.truncated')}
              </div>
            ) : null}
            {props.repositories.length === 0 ? null : (
              <ul
                className={classes.list}
                // biome-ignore lint/a11y/noRedundantRoles: Safari drops implicit list semantics when list-style is none.
                role='list'
                aria-label={t('sections.repositories')}
              >
                {rows.map((row, index) => (
                  <RepositoryTreeRow
                    key={row.entry.repoId}
                    t={t}
                    row={row}
                    index={index}
                    guideScopes={repositoryScopes[index] ?? []}
                    rows={rows}
                    selected={row.entry.repoId === props.selectedRepoId}
                    checked={selectedKeySet.has(row.entry.root)}
                    active={row.entry.repoId === activeId}
                    busy={props.busy}
                    rowInset={rowInset}
                    disclosureInset={disclosureInset}
                    syncState={props.syncActions.get(row.entry.repoId)}
                    menuOpen={props.menuOpen}
                    menuContent={props.menuContent}
                    onSelect={selectRows}
                    onSync={props.onSync}
                    onToggleMenu={props.onToggleMenu}
                    onToggleCollapsed={toggleCollapsed}
                    onActivate={setActiveRepoId}
                    onMoveActive={moveActive}
                    registerRow={registerRow}
                  />
                ))}
              </ul>
            )}
          </div>
        </Section>
      </div>
    </IndentGuidesProvider>
  )
}
