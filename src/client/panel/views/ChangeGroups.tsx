/**
 * The three change groups — merge conflicts, staged files, unstaged changes —
 * as path-sorted file lists or folder trees, with their section actions. They
 * render as nested groups inside the Workspace section; the workspace view owns
 * the surrounding section and commit area.
 */

import * as React from 'react'
import { buildFileTree } from '../../git/tree.ts'
import { CloseIcon, MinusIcon, PlusIcon, UndoIcon } from '../../icons.tsx'
import type {
  MenuTarget,
  MenuTargetDetail,
  MenuTargetKind,
  MenuTriggerFactory,
} from '../../menu/trigger.ts'
import type { ChangeEntry, ChangeRow, ChangeSort, ChangeView } from '../../types/domain.ts'
import type { LocaleBinder } from '../../types/dsh.ts'
import type { ChangeGroupMode } from '../change-groups.ts'
import { visibleChangeGroups } from '../change-groups.ts'
import type { CollapsedFolders } from '../change-view.ts'
import { IconButton } from '../controls.tsx'
import type { WorkspaceGroupLevel } from '../indent.ts'
import { indentForLevel, indentForRow, sectionGuideColumns } from '../indent.ts'
import { renderFileRows, renderFileTree } from '../rows.tsx'
import { Section } from '../Section.tsx'

/** Props of the three change groups. */
export interface ChangeGroupsProps {
  /** Locale binder. */
  readonly t: LocaleBinder
  /** Sorted conflicted files with display letters. */
  readonly mergeRows: readonly ChangeRow[]
  /** Sorted staged files with display letters. */
  readonly stagedRows: readonly ChangeRow[]
  /** Sorted unstaged files with display letters. */
  readonly changedRows: readonly ChangeRow[]
  /** File view every group renders. */
  readonly view: ChangeView
  /** Display order every group's rows follow; defaults to the path order. */
  readonly sort?: ChangeSort
  /** Folders each group's tree hides. */
  readonly collapsedFolders: CollapsedFolders
  /** Collapse or expand one folder of one group's tree. */
  readonly onToggleFolder: (mode: ChangeGroupMode, path: string) => void
  /** Open state per section id. */
  readonly openSections: Readonly<Record<string, boolean>>
  /** Whether the workspace pane folds away when its last open group closes. */
  readonly foldBodies: boolean
  /** An action is running. */
  readonly busy: boolean
  /** The repository exists and no action is running. */
  readonly canAct: boolean
  /** Toggle a section. */
  readonly onToggleSection: (id: string) => void
  /** Stage file entries. */
  readonly onStage: (entries: readonly ChangeEntry[]) => unknown
  /** Unstage file entries. */
  readonly onUnstage: (entries: readonly ChangeEntry[]) => unknown
  /** Mark one conflicted row resolved with its current working copy. */
  readonly onMarkResolved: (entry: ChangeEntry) => unknown
  /** Abort the merge in progress; absent when no merge owns the conflicts. */
  readonly onAbortMerge?: () => void
  /** Open the diff tab for an entry and mode. */
  readonly onOpenDiff: (entry: ChangeEntry, mode: 'staged' | 'changes') => void
  /** Ask to discard one entry. */
  readonly onDiscard: (entry: ChangeEntry) => void
  /** Ask to discard the changed group. */
  readonly onDiscardAll: () => void
  /** Host trigger binding. */
  readonly menuTrigger: MenuTriggerFactory | null
  /** Build a group-header menu target. */
  readonly sectionTarget: (section: string) => MenuTarget
  /** Build a file-row menu target. */
  readonly rowTarget: (kind: MenuTargetKind, detail: MenuTargetDetail) => MenuTarget
  /** Stable prefix separating one repository's section ids from another's. */
  readonly sectionIdPrefix?: string
  /** Workspace nesting level of this repository's change groups. */
  readonly level: WorkspaceGroupLevel
}

/**
 * Render the three groups as nested sections.
 * @param props - change-group props.
 * @returns the groups as one fragment.
 */
export function ChangeGroups(props: ChangeGroupsProps): React.ReactElement {
  const t = props.t
  const headerIndent = indentForLevel(props.level)
  const fileIndent = indentForRow(props.level)
  const headerGuides = sectionGuideColumns(props.level)
  const sectionGuideScopes = props.level === 2 ? ['repository'] : []
  const sectionId = (mode: ChangeGroupMode): string =>
    props.sectionIdPrefix === undefined ? mode : `${props.sectionIdPrefix}:${mode}`
  const sectionOpen = (mode: ChangeGroupMode): boolean =>
    props.sectionIdPrefix === undefined
      ? props.openSections[mode] === true
      : props.openSections[sectionId(mode)] !== false
  const headerGuideScopes = (mode: ChangeGroupMode): readonly string[] => {
    const group = `section:${sectionId(mode)}`
    return props.level === 2 ? ['repository', group] : [group]
  }
  const sectionActions: Record<'merge' | 'staged' | 'changes', React.ReactNode> = {
    merge:
      props.onAbortMerge === undefined ? null : (
        <IconButton
          label={t('commit.abortMerge')}
          title={t('commit.abortMerge')}
          disabled={!props.canAct}
          onClick={() => props.onAbortMerge?.()}
        >
          <CloseIcon size={14} />
        </IconButton>
      ),
    staged:
      props.stagedRows.length === 0 ? null : (
        <IconButton
          label={t('actions.unstageAll')}
          title={t('actions.unstageAll')}
          disabled={!props.canAct}
          onClick={() => {
            void props.onUnstage(props.stagedRows)
          }}
        >
          <MinusIcon size={14} />
        </IconButton>
      ),
    changes:
      props.changedRows.length === 0
        ? null
        : [
            <IconButton
              key='stage-all'
              label={t('actions.stageAll')}
              title={t('actions.stageAll')}
              disabled={!props.canAct}
              onClick={() => {
                void props.onStage(props.changedRows)
              }}
            >
              <PlusIcon size={14} />
            </IconButton>,
            <IconButton
              key='discard-all'
              label={t('actions.discardAll')}
              title={t('actions.discardAll')}
              disabled={!props.canAct}
              onClick={() => props.onDiscardAll()}
            >
              <UndoIcon size={14} />
            </IconButton>,
          ],
  }
  /**
   * Render one group's rows as the selected view, with its per-row actions and
   * menu target.
   * @param mode - group id.
   * @param rows - the group's sorted rows.
   * @returns file-row elements, with folder rows in the tree view.
   */
  const rowsFor = (
    mode: 'merge' | 'staged' | 'changes',
    rows: readonly ChangeRow[],
  ): React.ReactElement[] => {
    const context = {
      t,
      busy: props.busy,
      mode,
      onOpen: (entry: ChangeRow) => {
        if (entry.untrackedDirectory === true) return
        props.onOpenDiff(entry, mode === 'staged' ? 'staged' : 'changes')
      },
      onStage: (entry: ChangeRow) => {
        void props.onStage([entry])
      },
      onUnstage: (entry: ChangeRow) => {
        void props.onUnstage([entry])
      },
      onMarkResolved: (entry: ChangeRow) => {
        void props.onMarkResolved(entry)
      },
      onDiscard: (entry: ChangeRow) => props.onDiscard(entry),
      menuTrigger: props.menuTrigger,
      menuTarget: (entry: ChangeRow) =>
        props.rowTarget('file', { section: mode, path: entry.path }),
      indent: fileIndent,
      guideLevel: props.level,
      guideScopes: headerGuideScopes(mode),
    }
    if (props.view === 'tree') {
      const tree = buildFileTree(rows, {
        collapsed: props.collapsedFolders[mode],
        ...(props.sort === undefined ? {} : { sort: props.sort }),
      })
      return renderFileTree(tree, {
        ...context,
        onToggleFolder: (path) => props.onToggleFolder(mode, path),
      })
    }
    return renderFileRows(rows, context)
  }
  const visible = visibleChangeGroups(props)
  const shows = (mode: ChangeGroupMode): boolean => visible.includes(mode)
  const bridges = (mode: ChangeGroupMode): boolean => mode !== visible[visible.length - 1]
  return (
    <>
      {shows('merge') ? (
        <Section
          id={sectionId('merge')}
          title={t('sections.merge')}
          depth={props.level}
          indent={headerIndent}
          count={props.mergeRows.length}
          open={sectionOpen('merge')}
          guides={headerGuides}
          guideScopes={sectionGuideScopes}
          guideBridge={bridges('merge')}
          retainBody={props.foldBodies}
          onToggle={() => props.onToggleSection(sectionId('merge'))}
          actions={sectionActions.merge}
          menuTrigger={props.menuTrigger}
          menuHint={t('menu.hint')}
        >
          {rowsFor('merge', props.mergeRows)}
        </Section>
      ) : null}
      {shows('staged') ? (
        <Section
          id={sectionId('staged')}
          title={t('sections.staged')}
          depth={props.level}
          indent={headerIndent}
          count={props.stagedRows.length}
          open={sectionOpen('staged')}
          guides={headerGuides}
          guideScopes={sectionGuideScopes}
          guideBridge={bridges('staged')}
          retainBody={props.foldBodies}
          onToggle={() => props.onToggleSection(sectionId('staged'))}
          actions={sectionActions.staged}
          menuTrigger={props.menuTrigger}
          menuHint={t('menu.hint')}
          menuTarget={props.sectionTarget('staged')}
        >
          {rowsFor('staged', props.stagedRows)}
        </Section>
      ) : null}
      {shows('changes') ? (
        <Section
          id={sectionId('changes')}
          title={t('sections.changes')}
          depth={props.level}
          indent={headerIndent}
          count={props.changedRows.length}
          open={sectionOpen('changes')}
          guides={headerGuides}
          guideScopes={sectionGuideScopes}
          guideBridge={bridges('changes')}
          retainBody={props.foldBodies}
          onToggle={() => props.onToggleSection(sectionId('changes'))}
          actions={sectionActions.changes}
          menuTrigger={props.menuTrigger}
          menuHint={t('menu.hint')}
          menuTarget={props.sectionTarget('changes')}
        >
          {rowsFor('changes', props.changedRows)}
        </Section>
      ) : null}
    </>
  )
}
