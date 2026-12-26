/**
 * One changed-file row plus the flat-list and tree renderers shared by the
 * change groups and the commit-details view.
 */

import * as React from 'react'
import { splitPath, statusKey } from '../git/format.ts'
import type { FileTreeFolderRow, FileTreeRow } from '../git/tree.ts'
import { HostFileIcon } from '../host-file-icon.tsx'
import { CheckIcon, ChevronRightIcon, MinusIcon, PlusIcon, UndoIcon } from '../icons.tsx'
import type { MenuTarget, MenuTriggerFactory } from '../menu/trigger.ts'
import controls from '../styles/controls.module.css'
import { cx } from '../styles/cx.ts'
import foundation from '../styles/foundation.module.css'
import type { LocaleBinder } from '../types/dsh.ts'
import { IconButton } from './controls.tsx'
import { IndentGuides, useIndentGuideHover } from './IndentGuides.tsx'
import { INDENT_STEP, ROW_BASE_INSET, rowGuideColumns } from './indent.ts'

/** The fields a flat file row renders; working-tree and commit rows both fit. */
export interface FileRowEntry {
  /** Source family used in the element key. */
  readonly kind: string
  /** Index status character, when the row is a working-tree change. */
  readonly x?: string
  /** Worktree status character, when the row is a working-tree change. */
  readonly y?: string
  /** Repository-relative path. */
  readonly path: string
  /** Rename/copy source path. */
  readonly origPath?: string
  /** Display letter for the row's group. */
  readonly letter?: string
  /** Whether the row stands for a whole collapsed untracked directory. */
  readonly untrackedDirectory?: boolean
}

/** Group a flat file row belongs to. */
export type FileRowMode = 'merge' | 'staged' | 'changes' | 'commit'

/** Props of one file row. */
export interface FileRowProps<Entry extends FileRowEntry = FileRowEntry> {
  /** Row data. */
  readonly entry: Entry
  /** Display letter for the row's group. */
  readonly letter: string
  /** Locale binder. */
  readonly t: LocaleBinder
  /** Whether an action is running. */
  readonly busy?: boolean
  /** Group the row belongs to. */
  readonly mode: FileRowMode
  /** Open the row's diff. */
  readonly onOpen: (entry: Entry) => void
  /** Stage the row. */
  readonly onStage: (entry: Entry) => void
  /** Unstage the row. */
  readonly onUnstage: (entry: Entry) => void
  /** Ask to discard the row. */
  readonly onDiscard?: (entry: Entry) => void
  /** Mark one conflicted row resolved with its current working copy. */
  readonly onMarkResolved?: (entry: Entry) => void
  /** Host trigger binding; null or absent disables the row menu. */
  readonly menuTrigger?: MenuTriggerFactory | null
  /** Captured menu target for this row. */
  readonly menuTarget?: MenuTarget
  /** Rendered nesting level; omitted for flat lists. */
  readonly depth?: number
  /** Extra left inset in pixels for rows nested under a parent section. */
  readonly indent?: number
  /** Nesting level of the enclosing hierarchy; zero for a bare folder tree. */
  readonly guideLevel?: number
  /** Owning scope key for each rendered guide column, outermost first. */
  readonly guideScopes?: readonly string[]
  /** Whether to show the trailing dimmed directory; defaults to true. */
  readonly showDirectory?: boolean
}

/**
 * Render the file name with its parent directory on one line: the name keeps
 * the primary weight, and the dimmed directory keeps two equally named files
 * distinguishable in a flat list. The commit-details tree hides that directory
 * because its folder rows already carry the structure. The full path stays in
 * the row tooltip and in its accessible label.
 * @param props - file-row props.
 * @returns the row element.
 */
export function FileRow<Entry extends FileRowEntry>(
  props: FileRowProps<Entry>,
): React.ReactElement {
  const entry = props.entry
  const letter = props.letter
  const { dir, name } = splitPath(entry.path)
  const displayName = entry.untrackedDirectory === true ? `${name}/` : name
  const actionButtons: React.ReactNode[] = []
  if (props.mode === 'commit') {
    // Historical rows have no staging or discarding actions: the commit is
    // already recorded, so the row only opens its diff.
  } else if (props.mode === 'staged') {
    actionButtons.push(
      <IconButton
        key='unstage'
        label={props.t('actions.unstage')}
        title={props.t('actions.unstage')}
        disabled={props.busy === true}
        className={cx(controls.rowAction)}
        onClick={(event) => {
          event.stopPropagation()
          props.onUnstage(entry)
        }}
      >
        <MinusIcon size={14} />
      </IconButton>,
    )
  } else if (props.mode === 'changes') {
    actionButtons.push(
      <IconButton
        key='stage'
        label={props.t('actions.stage')}
        title={props.t('actions.stage')}
        disabled={props.busy === true}
        className={cx(controls.rowAction)}
        onClick={(event) => {
          event.stopPropagation()
          props.onStage(entry)
        }}
      >
        <PlusIcon size={14} />
      </IconButton>,
    )
    if (typeof props.onDiscard === 'function') {
      actionButtons.push(
        <IconButton
          key='discard'
          label={props.t('actions.discard')}
          title={props.t('actions.discard')}
          disabled={props.busy === true}
          className={cx(controls.rowAction)}
          onClick={(event) => {
            event.stopPropagation()
            props.onDiscard?.(entry)
          }}
        >
          <UndoIcon size={14} />
        </IconButton>,
      )
    }
  } else if (props.mode === 'merge' && typeof props.onMarkResolved === 'function') {
    actionButtons.push(
      <IconButton
        key='mark-resolved'
        label={props.t('actions.markResolved')}
        title={props.t('actions.markResolved')}
        disabled={props.busy === true}
        className={cx(controls.rowAction)}
        onClick={(event) => {
          event.stopPropagation()
          props.onMarkResolved?.(entry)
        }}
      >
        <CheckIcon size={14} />
      </IconButton>,
    )
  }
  const title = entry.origPath === undefined ? entry.path : `${entry.origPath} → ${entry.path}`
  const menuTrigger = typeof props.menuTrigger === 'function' ? props.menuTrigger : null
  const triggerProps =
    menuTrigger === null || props.menuTarget === undefined
      ? null
      : menuTrigger(props.menuTarget, { 'aria-haspopup': 'menu' })
  // The selection button owns the keyboard gesture and menu ARIA; the row
  // surface only forwards pointer context-menu gestures so a right-click
  // anywhere on the row still opens the same menu.
  const rowMenuProps: Record<string, unknown> =
    triggerProps !== null && typeof triggerProps.onContextMenu === 'function'
      ? { onContextMenu: triggerProps.onContextMenu }
      : {}
  const openButtonProps: Record<string, unknown> =
    triggerProps === null ? {} : { ...triggerProps, 'aria-haspopup': 'menu' }
  const paddingLeft =
    props.indent === undefined && props.depth === undefined
      ? undefined
      : `${ROW_BASE_INSET + (props.indent ?? 0) + (props.depth ?? 0) * INDENT_STEP}px`
  const guideColumns = rowGuideColumns(props.guideLevel ?? 0, props.depth ?? 0)
  const guideScopes = props.guideScopes ?? []
  const guideHover = useIndentGuideHover(guideColumns, guideScopes)
  const label = `${props.t(statusKey(letter))} ${entry.path}${entry.untrackedDirectory === true ? '/' : ''}`
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: the row surface is a pointer convenience; its selection button owns keyboard activation.
    // biome-ignore lint/a11y/useKeyWithClickEvents: keyboard activation lives on the nested selection button.
    <div
      className={cx(controls.row, controls.fileRow, controls.guideHost)}
      title={title}
      onClick={() => props.onOpen(entry)}
      {...guideHover}
      {...rowMenuProps}
      {...(paddingLeft === undefined ? {} : { style: { paddingLeft } })}
    >
      <IndentGuides columns={guideColumns} scopes={guideScopes} />
      <button
        type='button'
        className={cx(controls.rowButton, controls.fileOpen)}
        aria-label={label}
        onClick={(event) => {
          event.stopPropagation()
          props.onOpen(entry)
        }}
        {...openButtonProps}
      >
        <span className={controls.rowIcon}>
          <HostFileIcon path={entry.path} size={16} />
        </span>
        <span className={controls.fileName}>{displayName}</span>
        {entry.origPath === undefined ? null : (
          <span className={controls.fileArrow} title={entry.origPath}>
            {`\u2190 ${splitPath(entry.origPath).name}`}
          </span>
        )}
        {dir === '' || props.showDirectory === false ? null : (
          <span className={controls.fileDir} title={entry.path}>
            {dir}
          </span>
        )}
      </button>
      <span className={controls.fileActions}>{actionButtons}</span>
      <span className={controls.status} data-status={letter}>
        {letter}
      </span>
    </div>
  )
}

/** Row wiring shared by every flat list. */
export interface FileRowsContext<Entry extends FileRowEntry> {
  /** Locale binder. */
  readonly t: LocaleBinder
  /** Whether an action is running. */
  readonly busy: boolean
  /** Group the rows belong to. */
  readonly mode: FileRowMode
  /** Open one row's diff. */
  readonly onOpen: (entry: Entry) => void
  /** Stage one row. */
  readonly onStage: (entry: Entry) => void
  /** Unstage one row. */
  readonly onUnstage: (entry: Entry) => void
  /** Ask to discard one row. */
  readonly onDiscard: (entry: Entry) => void
  /** Mark one conflicted row resolved with its current working copy. */
  readonly onMarkResolved?: (entry: Entry) => void
  /** Host trigger binding; null disables row menus. */
  readonly menuTrigger: MenuTriggerFactory | null
  /** Captured menu target for one row. */
  readonly menuTarget?: (entry: Entry) => MenuTarget
  /** Extra left inset shared by every row of this list. */
  readonly indent?: number
  /** Nesting level of the enclosing hierarchy; zero for a bare folder tree. */
  readonly guideLevel?: number
  /** Owning scope key for each rendered guide column, outermost first. */
  readonly guideScopes?: readonly string[]
}

/**
 * Build one file-row element, optionally indented for the folder tree.
 * @param entry - row data.
 * @param context - row wiring.
 * @param treeDepth - nesting level for tree rows; omitted for flat lists.
 * @returns the file-row element.
 */
function fileRowElement<Entry extends FileRowEntry>(
  entry: Entry,
  context: FileRowsContext<Entry>,
  treeDepth?: number,
  folderScopes: readonly string[] = [],
): React.ReactElement {
  const target = context.menuTarget === undefined ? undefined : context.menuTarget(entry)
  const guideScopes = [...(context.guideScopes ?? []), ...folderScopes]
  return (
    <FileRow<Entry>
      key={`file:${entry.kind}:${entry.path}:${entry.x}:${entry.y}:${entry.letter ?? ''}`}
      entry={entry}
      letter={entry.letter ?? ''}
      t={context.t}
      busy={context.busy}
      mode={context.mode}
      onOpen={context.onOpen}
      onStage={context.onStage}
      onUnstage={context.onUnstage}
      onDiscard={context.onDiscard}
      {...(context.onMarkResolved === undefined ? {} : { onMarkResolved: context.onMarkResolved })}
      menuTrigger={context.menuTrigger}
      guideLevel={context.guideLevel ?? 0}
      guideScopes={guideScopes}
      {...(treeDepth === undefined ? {} : { depth: treeDepth, showDirectory: false })}
      {...(context.indent === undefined ? {} : { indent: context.indent })}
      {...(target === undefined ? {} : { menuTarget: target })}
    />
  )
}

/**
 * Render one flat list of changed-file rows.
 * @param entries - rows in display order, carrying the display `letter` where one applies.
 * @param context - row wiring.
 * @returns one file-row element per entry.
 */
export function renderFileRows<Entry extends FileRowEntry>(
  entries: readonly Entry[],
  context: FileRowsContext<Entry>,
): React.ReactElement[] {
  return entries.map((entry) => fileRowElement(entry, context))
}

/**
 * Render one folder row of the commit-details tree as a disclosure control: an
 * expansion arrow replaces the folder glyph, and the row toggles its whole
 * subtree by pointer, Enter or Space without opening a diff or a menu.
 * @param props - folder row data and its toggle handler.
 * @returns the folder row element.
 */
export function FileFolderRow(props: {
  readonly folder: FileTreeFolderRow
  readonly onToggle: (path: string) => void
  /** Extra left inset in pixels for a tree nested under a parent section. */
  readonly indent?: number
  /** Nesting level of the enclosing hierarchy; zero for a bare folder tree. */
  readonly guideLevel?: number
  /** Owning scope key for each rendered guide column, outermost first. */
  readonly guideScopes?: readonly string[]
}): React.ReactElement {
  const folder = props.folder
  const open = !folder.collapsed
  const guideColumns = rowGuideColumns(props.guideLevel ?? 0, folder.depth)
  const guideScopes = props.guideScopes ?? []
  const guideHover = useIndentGuideHover(guideColumns, guideScopes)
  return (
    // biome-ignore lint/a11y/useSemanticElements: the folder row keeps the shared row layout.
    <div
      className={cx(controls.row, controls.folderRow, controls.guideHost)}
      role='button'
      tabIndex={0}
      aria-expanded={open}
      title={folder.path}
      style={{
        paddingLeft: `${ROW_BASE_INSET + (props.indent ?? 0) + folder.depth * INDENT_STEP}px`,
      }}
      {...guideHover}
      onClick={() => props.onToggle(folder.path)}
      onKeyDown={(event: React.KeyboardEvent<HTMLElement>) => {
        if (event.key !== 'Enter' && event.key !== ' ') return
        event.preventDefault()
        props.onToggle(folder.path)
      }}
    >
      <IndentGuides columns={guideColumns} scopes={guideScopes} />
      <span className={controls.folderToggle}>
        <span className={foundation.chevron} data-open={open ? 'true' : 'false'}>
          <ChevronRightIcon size={12} />
        </span>
      </span>
      <span className={controls.folderName}>{folder.label}</span>
    </div>
  )
}

/** Row wiring of the commit-details folder tree. */
export interface FileTreeContext<Entry extends FileRowEntry> extends FileRowsContext<Entry> {
  /** Collapse or expand one folder row's subtree. */
  readonly onToggleFolder: (path: string) => void
}

/**
 * Render the commit-details folder tree.
 * @param rows - tree rows in display order.
 * @param context - row wiring shared with the flat lists plus the folder toggle.
 * @returns one folder or file row element per row.
 */
export function renderFileTree<Entry extends FileRowEntry>(
  rows: readonly FileTreeRow<Entry>[],
  context: FileTreeContext<Entry>,
): React.ReactElement[] {
  const folderPaths: string[] = []
  return rows.map((row) => {
    folderPaths.length = row.depth
    const folderScopes = folderPaths.map((path) => `folder:${path}`)
    if (row.type !== 'folder') {
      return fileRowElement(row.entry, context, row.depth, folderScopes)
    }
    folderPaths[row.depth] = row.path
    return (
      <FileFolderRow
        key={`folder:${row.path}`}
        folder={row}
        onToggle={context.onToggleFolder}
        {...(context.indent === undefined ? {} : { indent: context.indent })}
        {...(context.guideLevel === undefined ? {} : { guideLevel: context.guideLevel })}
        guideScopes={[...(context.guideScopes ?? []), ...folderScopes]}
      />
    )
  })
}
