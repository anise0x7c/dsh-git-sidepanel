/**
 * One commit's details inside the Git panel: a back control, the commit
 * metadata, and the folder tree of files the commit changed. The view renders as
 * a card above the panel's still-mounted change list and graph; the panel
 * returns here with new props for every load, so it only renders.
 */

import * as React from 'react'
import { formatAgo } from '../../git/format.ts'
import { buildFileTree } from '../../git/tree.ts'
import { ArrowLeftIcon } from '../../icons.tsx'
import type {
  MenuTarget,
  MenuTargetDetail,
  MenuTargetKind,
  MenuTriggerFactory,
} from '../../menu/trigger.ts'
import chrome from '../../styles/chrome.module.css'
import controls from '../../styles/controls.module.css'
import foundation from '../../styles/foundation.module.css'
import overlays from '../../styles/overlays.module.css'
import type { CommitFileRow, Failure } from '../../types/domain.ts'
import type { LocaleBinder } from '../../types/dsh.ts'
import { IconButton } from '../controls.tsx'
import type { CommitSummaryPreview, LoadedCommitDetails } from '../hooks/useCommitDetails.ts'
import { renderFileTree } from '../rows.tsx'
import classes from './CommitDetails.module.css'

/** Props of the commit-details view. */
export interface CommitDetailsProps {
  /** Locale binder. */
  readonly t: LocaleBinder
  /** Graph row the user activated. */
  readonly summary: CommitSummaryPreview
  /** Fetched commit record and file list. */
  readonly details: LoadedCommitDetails | null
  /** Whether the file list is loading. */
  readonly loading: boolean
  /** Failed file-list read. */
  readonly failure: Failure | null
  /** Sorted changed files with display letters. */
  readonly files: readonly CommitFileRow[]
  /** Folder paths whose subtrees the tree hides. */
  readonly collapsedFolders: ReadonlySet<string>
  /** Collapse or expand one folder of the tree. */
  readonly onToggleFolder: (path: string) => void
  /** Leave the details view. */
  readonly onBack: () => void
  /** Retry the failed read. */
  readonly onRetry: () => void
  /** Open one changed file's diff. */
  readonly onOpenFile: (entry: CommitFileRow) => void
  /** Host trigger binding. */
  readonly menuTrigger: MenuTriggerFactory | null
  /** Build a file-row menu target. */
  readonly rowTarget: (kind: MenuTargetKind, detail: MenuTargetDetail) => MenuTarget
}

/**
 * Render one commit's details.
 * @param props - commit-details props.
 * @returns the commit-details element.
 */
export function CommitDetails(props: CommitDetailsProps): React.ReactElement {
  const t = props.t
  const summary = props.summary
  const commit = props.details?.commit ?? summary
  const subject =
    typeof commit.subject === 'string' && commit.subject !== ''
      ? commit.subject
      : t('graph.noSubject')
  const author = typeof commit.author === 'string' ? commit.author : ''
  const body = props.details?.commit?.body ?? ''
  const hasDetails = props.details !== null
  const files = props.files

  let filesBody: React.ReactNode
  if (props.loading === true && !hasDetails) {
    filesBody = (
      <div key='loading' className={classes.commitNote}>
        {t('commitDetails.loading')}
      </div>
    )
  } else if (props.failure !== null && props.failure !== undefined) {
    // The Toast carries the failure text and icon; this note keeps the retry
    // reachable after the notice fades.
    filesBody = (
      <div key='error' className={classes.commitNote}>
        {t('error.title')}{' '}
        <button type='button' className={controls.linkBtn} onClick={props.onRetry}>
          {t('retry')}
        </button>
      </div>
    )
  } else if (files.length === 0) {
    filesBody = (
      <div key='empty' className={classes.commitNote}>
        {t('commitDetails.empty')}
      </div>
    )
  } else {
    filesBody = renderFileTree(buildFileTree(files, { collapsed: props.collapsedFolders }), {
      t,
      busy: false,
      mode: 'commit',
      onOpen: props.onOpenFile,
      onStage: () => {},
      onUnstage: () => {},
      onDiscard: () => {},
      onToggleFolder: props.onToggleFolder,
      menuTrigger: props.menuTrigger,
      menuTarget: (entry) => props.rowTarget('commitFile', { section: 'commit', path: entry.path }),
    })
  }

  return (
    <div className={classes.commitView} data-commit={commit.oid ?? ''}>
      <div className={overlays.commitToolbar}>
        <IconButton
          label={t('commitDetails.back')}
          title={t('commitDetails.back')}
          onClick={props.onBack}
        >
          <ArrowLeftIcon size={14} />
        </IconButton>
        <span
          className={classes.commitHash}
          title={typeof commit.oid === 'string' ? commit.oid : ''}
        >
          {typeof commit.shortOid === 'string' ? commit.shortOid : ''}
        </span>
        <span className={overlays.commitSubject} title={subject}>
          {subject}
        </span>
      </div>
      <div className={classes.commitMeta}>
        {author === '' ? null : <span key='author'>{author}</span>}
        {author === '' ? null : (
          <span key='dot' className={foundation.dot}>
            {'\u00b7'}
          </span>
        )}
        <span key='time'>{formatAgo(t, Number(commit.authoredAt) || 0)}</span>
      </div>
      {body === '' ? null : <pre className={classes.commitBody}>{body}</pre>}
      <div className={classes.commitFilesHeader}>
        <span className={chrome.sectionTitle}>{t('commitDetails.files')}</span>
        {files.length === 0 ? null : (
          <span className={chrome.sectionCount}>{String(files.length)}</span>
        )}
      </div>
      {props.details?.truncated === true ? (
        <div className={classes.commitNote}>
          {t('commitDetails.truncated', { n: files.length })}
        </div>
      ) : null}
      {filesBody}
    </div>
  )
}
