/**
 * Commit message box: the textarea, its hint, and the split commit button.
 */

import type React from 'react'
import { createElement, useLayoutEffect, useRef } from 'react'
import { CheckIcon, ChevronDownIcon, RefreshIcon, SparkleIcon } from '../../icons.ts'
import type { LocaleBinder } from '../../types/dsh.ts'
import { autoGrowTextArea } from '../autosize.ts'
import type { CommitMode } from '../commit-mode.ts'
import { CommitMenu } from './CommitMenu.ts'

const h = createElement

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
  const primary = h(
    'button',
    {
      type: 'button',
      className: 'dshgg-btn dshgg-btnPrimary dshgg-commitMain',
      disabled,
      title,
      onClick: () => (syncing ? props.onSync() : props.onChoose('commit')),
    },
    h(syncing ? RefreshIcon : CheckIcon, { size: 14 }),
    label,
  )
  // The generation control floats inside the message box, so the box grows and
  // shrinks exactly as before; the textarea reserves room for it and the button
  // stays out of the typed text. A running generation keeps the control
  // focusable — it only reports `aria-disabled` — so keyboard focus never
  // falls back to the document, and a second press is guarded instead of
  // disabling the element under the pointer. The sparkle stays and floats up
  // and down while the model writes (see `styles/commit-box.css`), so the
  // control keeps the identity it invites the click with.
  const suggestBusy = props.suggesting
  const suggest = h(
    'button',
    {
      type: 'button',
      className: 'dshgg-commitSuggest',
      disabled: props.busy !== null || !props.canSuggest,
      'aria-disabled': suggestBusy || props.busy !== null ? 'true' : undefined,
      title: suggestTitle,
      'aria-label': suggestBusy ? t('commit.suggesting') : t('commit.suggest'),
      'aria-busy': suggestBusy ? 'true' : undefined,
      onClick: () => {
        if (!suggestBusy) props.onSuggest()
      },
    },
    h(SparkleIcon, { size: 13 }),
  )
  // The running state is the one piece of progress a screen reader cannot get
  // from the icon, and the answer itself lands in the message box that keeps
  // focus on the control.
  const suggestionStatus = h(
    'span',
    { className: 'dshgg-srOnly', role: 'status', 'aria-live': 'polite' },
    suggestBusy ? t('commit.suggesting') : '',
  )
  return h(
    'div',
    { className: 'dshgg-commitBox' },
    h(
      'div',
      { className: 'dshgg-commitMessageWrap' },
      h('textarea', {
        ref: messageArea,
        className: 'dshgg-commitMessage',
        value: props.message,
        rows: 1,
        spellCheck: false,
        placeholder: props.placeholder,
        'aria-label': t('commit.action'),
        disabled: props.busy !== null,
        onChange: (event: React.ChangeEvent<HTMLTextAreaElement>) =>
          props.onChange(event.target.value),
        onKeyDown: (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
          if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
            event.preventDefault()
            if (syncing) props.onSync()
            else props.onChoose('commit')
          }
        },
      }),
      suggest,
      suggestionStatus,
    ),
    h(
      'div',
      {
        className: 'dshgg-commitActions',
        ref: props.menuWrapRef,
        'data-disabled': disabled ? 'true' : undefined,
        'data-sync': syncing ? 'true' : undefined,
      },
      primary,
      syncing
        ? null
        : [
            h('span', {
              key: 'divider',
              className: 'dshgg-commitDivider',
              'aria-hidden': 'true',
            }),
            h(
              'button',
              {
                key: 'expand',
                type: 'button',
                className: 'dshgg-btn dshgg-btnPrimary dshgg-commitExpand',
                'aria-label': t('commit.menu'),
                title: t('commit.menu'),
                'aria-haspopup': 'menu',
                'aria-expanded': props.menuOpen,
                disabled,
                onClick: props.onToggleMenu,
              },
              h(ChevronDownIcon, { size: 12 }),
            ),
          ],
      props.menuOpen && !syncing
        ? h(CommitMenu, {
            t,
            blocked: disabled,
            canPush: props.canPush,
            onChoose: props.onChoose,
          })
        : null,
    ),
  )
}
