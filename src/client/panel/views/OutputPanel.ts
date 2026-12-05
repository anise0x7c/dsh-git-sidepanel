/**
 * The output card: one panel that switches between the Git channel, the AI
 * commit channel and the plugin channel, with a back control, Refresh and
 * Clear, and one monospace row per Host log entry.
 */

import type React from 'react'
import { createElement, useEffect, useRef } from 'react'
import { errorText, formatLogTimestamp } from '../../git/format.ts'
import { ArrowLeftIcon, RefreshIcon, TrashIcon } from '../../icons.ts'
import type { Failure, OutputChannel, OutputEntry } from '../../types/domain.ts'
import type { LocaleBinder } from '../../types/dsh.ts'
import { IconButton } from '../controls.ts'

const h = createElement

/** Empty note each channel shows before the first entry. */
const EMPTY_NOTE: Readonly<Record<OutputChannel, string>> = {
  git: 'output.empty',
  commit: 'output.commitEmpty',
  plugin: 'output.pluginEmpty',
}

/** Props of the output card. */
export interface OutputPanelProps {
  /** Locale binder. */
  readonly t: LocaleBinder
  /** Channel currently shown. */
  readonly channel: OutputChannel
  /** Switch to another channel without leaving the card. */
  readonly onSelectChannel: (channel: OutputChannel) => void
  /** Entries read from the Host, oldest first. */
  readonly lines: readonly OutputEntry[]
  /** Whether a read is running. */
  readonly loading: boolean
  /** Failed read or clear. */
  readonly failure: Failure | null
  /** Whether the Host dropped entries the card had not read. */
  readonly truncated: boolean
  /** Leave the output card. */
  readonly onBack: () => void
  /** Ask for entries newer than the current cursor. */
  readonly onRefresh: () => void
  /** Remove the Session's entries. */
  readonly onClear: () => void
}

/**
 * Render an output card.
 * @param props - output-card props.
 * @returns the output card element.
 */
export function OutputPanel(props: OutputPanelProps): React.ReactElement {
  const t = props.t
  const bodyRef = useRef<HTMLDivElement | null>(null)
  const title = t('output.title')

  // Follow the newest line as entries arrive, like the Code OSS channel.
  // biome-ignore lint/correctness/useExhaustiveDependencies: the effect scrolls whenever the rendered entry list changes.
  useEffect(() => {
    const body = bodyRef.current
    if (body !== null) body.scrollTop = body.scrollHeight
  }, [props.lines])

  const failureNote =
    props.failure === null
      ? null
      : h(
          'div',
          { key: 'failure', className: 'dshgg-outputNote' },
          errorText(t, props.failure),
          ' ',
          h(
            'button',
            { type: 'button', className: 'dshgg-linkBtn', onClick: props.onRefresh },
            t('retry'),
          ),
        )

  let body: React.ReactNode
  if (props.failure !== null && props.lines.length === 0) {
    body = failureNote
  } else if (props.loading && props.lines.length === 0) {
    body = h('div', { key: 'loading', className: 'dshgg-outputNote' }, t('output.loading'))
  } else if (props.lines.length === 0) {
    body = h('div', { key: 'empty', className: 'dshgg-outputNote' }, t(EMPTY_NOTE[props.channel]))
  } else {
    body = props.lines.map((entry) =>
      h(
        'div',
        {
          key: entry.seq,
          className: 'dshgg-outputLine',
          'data-level': entry.level,
        },
        h('span', { className: 'dshgg-outputTime' }, formatLogTimestamp(entry.at)),
        h('span', { className: 'dshgg-outputTag' }, `[${entry.level}]`),
        h('span', { className: 'dshgg-outputScope' }, `[${entry.scope}]`),
        h('span', { className: 'dshgg-outputMessage' }, entry.message),
      ),
    )
  }

  return h(
    'div',
    {
      className: 'dshgg-outputView',
      'data-output': '',
      role: 'region',
      'aria-label': title,
    },
    h(
      'div',
      { className: 'dshgg-commitToolbar' },
      h(
        IconButton,
        {
          label: t('output.back'),
          title: t('output.back'),
          onClick: props.onBack,
        },
        h(ArrowLeftIcon, { size: 14 }),
      ),
      h('span', { className: 'dshgg-commitSubject', title }, title),
      h(
        IconButton,
        {
          label: t('output.refresh'),
          title: t('output.refresh'),
          spinning: props.loading && props.lines.length === 0,
          onClick: props.onRefresh,
        },
        h(RefreshIcon, { size: 14 }),
      ),
      h(
        IconButton,
        {
          label: t('output.clear'),
          title: t('output.clear'),
          onClick: props.onClear,
        },
        h(TrashIcon, { size: 14 }),
      ),
    ),
    h(
      'div',
      {
        className: 'dshgg-outputTabs',
        role: 'group',
        'aria-label': t('output.channelLabel'),
      },
      h(
        'button',
        {
          type: 'button',
          className: 'dshgg-outputTab',
          'data-channel': 'git',
          'aria-pressed': props.channel === 'git',
          onClick: () => props.onSelectChannel('git'),
        },
        t('output.tabGit'),
      ),
      h(
        'button',
        {
          type: 'button',
          className: 'dshgg-outputTab',
          'data-channel': 'commit',
          'aria-pressed': props.channel === 'commit',
          onClick: () => props.onSelectChannel('commit'),
        },
        t('output.tabCommit'),
      ),
      h(
        'button',
        {
          type: 'button',
          className: 'dshgg-outputTab',
          'data-channel': 'plugin',
          'aria-pressed': props.channel === 'plugin',
          onClick: () => props.onSelectChannel('plugin'),
        },
        t('output.tabPlugin'),
      ),
    ),
    props.truncated && props.lines.length > 0
      ? h('div', { className: 'dshgg-outputTruncated', role: 'status' }, t('output.truncated'))
      : null,
    props.failure !== null && props.lines.length > 0 ? failureNote : null,
    h('div', { className: 'dshgg-outputBody', ref: bodyRef, tabIndex: 0 }, body),
  )
}
