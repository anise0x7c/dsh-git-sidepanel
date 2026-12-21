/**
 * Commit message box: the textarea, its hint, and the split commit button.
 */

import * as React from 'react'
import { useLayoutEffect, useRef } from 'react'
import { CheckIcon, ChevronDownIcon, SparkleIcon, SyncIcon } from '../../icons.tsx'
import controls from '../../styles/controls.module.css'
import { cx } from '../../styles/cx.ts'
import foundation from '../../styles/foundation.module.css'
import type { LocaleBinder } from '../../types/dsh.ts'
import { autoGrowTextArea } from '../autosize.ts'
import type { CommitMode } from '../commit-mode.ts'
import classes from './CommitBox.module.css'
import { CommitMenu } from './CommitMenu.tsx'

/** Props of the commit message box. */
export interface CommitBoxProps {
  /** Locale binder. */
  readonly t: LocaleBinder
  /** Current commit message. */
  readonly message: string
  /** Hint shown on the main button. */
  readonly hint: string
  /** Textarea placeholder. */
  readonly placeholder: string
  /** Current busy operation name or null. */
  readonly busy: string | null
  /** Whether the action menu is open. */
  readonly menuOpen: boolean
  /** Wrapper the action menu renders inside for outside-press dismissal. */
  readonly menuWrapRef: React.RefObject<HTMLDivElement | null>
  /** Expand control that receives focus again when Escape closes the menu. */
  readonly menuTriggerRef: React.RefObject<HTMLButtonElement | null>
  /** Toggle the action menu. */
  readonly onToggleMenu: () => void
  /** Run the chosen commit variant. */
  readonly onChoose: (mode: CommitMode) => void
  /** Local commits the clean workspace syncs; zero keeps the commit action. */
  readonly syncCount: number
  /** Run Sync from the primary action. */
  readonly onSync: () => void
  /** Whether the current branch tracks an upstream. */
  readonly canPush: boolean
  /** Whether the workspace has a change the model could describe. */
  readonly canSuggest: boolean
  /** Whether the model is writing the current message. */
  readonly suggesting: boolean
  /** Message change handler. */
  readonly onChange: (message: string) => void
  /** Ask the session's model for a commit message. */
  readonly onSuggest: () => void
}

/**
 * Render the commit box.
 * @param props - commit box props.
 * @returns commit box element.
 */
export function CommitBox(props: CommitBoxProps): React.ReactElement {
  const t = props.t
  const messageArea = useRef<HTMLTextAreaElement | null>(null)
  // Size the box before it paints, so a message that is already wrapped when the
  // panel shows it never flashes at one line.
  // biome-ignore lint/correctness/useExhaustiveDependencies: props.message regrows the box; it is not read here.
  useLayoutEffect(() => {
    const area = messageArea.current
    if (area === null) return
    return autoGrowTextArea(area)
  }, [props.message])
  const disabled = props.busy !== null || (props.syncCount === 0 && props.message.trim() === '')
  const committing =
    props.busy === 'commit' ||
    props.busy === 'amend' ||
    props.busy === 'commit-push' ||
    props.busy === 'commit-sync'
  // A clean workspace whose branch is ahead of its upstream has nothing to
  // commit and everything to sync: the primary action becomes that sync and the
  // commit variants stay out of reach until a change exists again.
  const syncing = props.syncCount > 0
  const label = syncing
    ? props.busy === 'sync'
      ? t('commit.syncing')
      : t('commit.syncCount', { count: props.syncCount })
    : committing
      ? t('commit.committing')
      : t('commit.action')
  const title = syncing ? t('commit.syncHint') : props.hint
  const suggestTitle = props.suggesting
    ? t('commit.suggesting')
    : props.busy !== null
      ? t('menu.busy')
      : props.canSuggest
        ? t('commit.suggestHint')
        : t('commit.suggestUnavailable')
  const PrimaryIcon = syncing ? SyncIcon : CheckIcon
  const primary = (
    <button
      type='button'
      className={cx(controls.btn, controls.btnPrimary, classes.commitMain)}
      disabled={disabled}
      title={title}
      onClick={() => (syncing ? props.onSync() : props.onChoose('commit'))}
    >
      <PrimaryIcon size={14} />
      {label}
    </button>
  )
  // The generation control floats inside the message box, so the box grows and
  // shrinks exactly as before; the textarea reserves room for it and the button
  // stays out of the typed text. A running generation keeps the control
  // focusable — it only reports `aria-disabled` — so keyboard focus never
  // falls back to the document, and a second press is guarded instead of
  // disabling the element under the pointer. The sparkle stays and floats up
  // and down while the model writes (see `CommitBox.module.css`), so the
  // control keeps the identity it invites the click with.
  const suggestBusy = props.suggesting
  const suggest = (
    <button
      type='button'
      className={classes.commitSuggest}
      disabled={props.busy !== null || !props.canSuggest}
      aria-disabled={suggestBusy || props.busy !== null ? 'true' : undefined}
      title={suggestTitle}
      aria-label={suggestBusy ? t('commit.suggesting') : t('commit.suggest')}
      aria-busy={suggestBusy ? 'true' : undefined}
      onClick={() => {
        if (!suggestBusy) props.onSuggest()
      }}
    >
      <SparkleIcon size={13} />
    </button>
  )
  // The running state is the one piece of progress a screen reader cannot get
  // from the icon, and the answer itself lands in the message box that keeps
  // focus on the control.
  const suggestionStatus = (
    <span className={foundation.srOnly} role='status' aria-live='polite'>
      {suggestBusy ? t('commit.suggesting') : ''}
    </span>
  )
  return (
    <div className={classes.commitBox}>
      <div className={classes.commitMessageWrap}>
        <textarea
          ref={messageArea}
          className={classes.commitMessage}
          value={props.message}
          rows={1}
          spellCheck={false}
          placeholder={props.placeholder}
          aria-label={t('commit.action')}
          disabled={props.busy !== null}
          onChange={(event: React.ChangeEvent<HTMLTextAreaElement>) =>
            props.onChange(event.target.value)
          }
          onKeyDown={(event: React.KeyboardEvent<HTMLTextAreaElement>) => {
            if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
              event.preventDefault()
              if (syncing) props.onSync()
              else props.onChoose('commit')
            }
          }}
        />
        {suggest}
        {suggestionStatus}
      </div>
      <div
        className={classes.commitActions}
        ref={props.menuWrapRef}
        data-disabled={disabled ? 'true' : undefined}
        data-sync={syncing ? 'true' : undefined}
      >
        {primary}
        {syncing
          ? null
          : [
              <span key='divider' className={classes.commitDivider} aria-hidden='true' />,
              <button
                key='expand'
                type='button'
                className={cx(controls.btn, controls.btnPrimary, classes.commitExpand)}
                aria-label={t('commit.menu')}
                title={t('commit.menu')}
                aria-haspopup='menu'
                aria-expanded={props.menuOpen}
                disabled={disabled}
                ref={props.menuTriggerRef}
                onClick={props.onToggleMenu}
              >
                <ChevronDownIcon size={12} />
              </button>,
            ]}
        {props.menuOpen && !syncing ? (
          <CommitMenu
            t={t}
            blocked={disabled}
            canPush={props.canPush}
            onChoose={props.onChoose}
            returnFocusRef={props.menuTriggerRef}
          />
        ) : null}
      </div>
    </div>
  )
}
