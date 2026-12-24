/**
 * The output card: one panel that switches between the Git channel, the AI
 * commit channel and the plugin channel, with a back control, Refresh and
 * Clear, and one monospace row per Host log entry.
 */

import * as React from 'react'
import { errorText, formatLogTimestamp } from '../../git/format.ts'
import { ArrowLeftIcon, RefreshIcon, TrashIcon } from '../../icons.tsx'
import controls from '../../styles/controls.module.css'
import overlays from '../../styles/overlays.module.css'
import type { Failure, OutputChannel, OutputEntry } from '../../types/domain.ts'
import type { LocaleBinder } from '../../types/dsh.ts'
import { IconButton } from '../controls.tsx'
import classes from './OutputPanel.module.css'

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
  const bodyRef = React.useRef<HTMLDivElement | null>(null)
  const title = t('output.title')

  // Follow the newest line as entries arrive, like the Code OSS channel.
  // biome-ignore lint/correctness/useExhaustiveDependencies: the effect scrolls whenever the rendered entry list changes.
  React.useEffect(() => {
    const body = bodyRef.current
    if (body !== null) body.scrollTop = body.scrollHeight
  }, [props.lines])

  const failureNote =
    props.failure === null ? null : (
      <div key='failure' className={classes.outputNote}>
        {errorText(t, props.failure)}{' '}
        <button type='button' className={controls.linkBtn} onClick={props.onRefresh}>
          {t('retry')}
        </button>
      </div>
    )

  let body: React.ReactNode
  if (props.failure !== null && props.lines.length === 0) {
    body = failureNote
  } else if (props.loading && props.lines.length === 0) {
    body = (
      <div key='loading' className={classes.outputNote}>
        {t('output.loading')}
      </div>
    )
  } else if (props.lines.length === 0) {
    body = (
      <div key='empty' className={classes.outputNote}>
        {t(EMPTY_NOTE[props.channel])}
      </div>
    )
  } else {
    body = props.lines.map((entry) => (
      <div key={entry.seq} className={classes.outputLine} data-level={entry.level}>
        <span className={classes.outputMeta}>
          <span className={classes.outputTime}>{formatLogTimestamp(entry.at)}</span>
          <span className={classes.outputTag}>{`[${entry.level}]`}</span>
          <span className={classes.outputScope}>{`[${entry.scope}]`}</span>
        </span>
        <span className={classes.outputMessage}>{entry.message}</span>
      </div>
    ))
  }

  return (
    // biome-ignore lint/a11y/useSemanticElements: retain the existing named region and layout.
    <div className={classes.outputView} data-output='' role='region' aria-label={title}>
      <div className={overlays.commitToolbar}>
        <IconButton label={t('output.back')} title={t('output.back')} onClick={props.onBack}>
          <ArrowLeftIcon size={14} />
        </IconButton>
        <span className={overlays.commitSubject} title={title}>
          {title}
        </span>
        <IconButton
          label={t('output.refresh')}
          title={t('output.refresh')}
          spinning={props.loading && props.lines.length === 0}
          onClick={props.onRefresh}
        >
          <RefreshIcon size={14} />
        </IconButton>
        <IconButton label={t('output.clear')} title={t('output.clear')} onClick={props.onClear}>
          <TrashIcon size={14} />
        </IconButton>
      </div>
      {/* biome-ignore lint/a11y/useSemanticElements: this is a labelled button group, not form fields. */}
      <div className={classes.outputTabs} role='group' aria-label={t('output.channelLabel')}>
        <button
          type='button'
          className={classes.outputTab}
          data-channel='git'
          aria-pressed={props.channel === 'git'}
          onClick={() => props.onSelectChannel('git')}
        >
          {t('output.tabGit')}
        </button>
        <button
          type='button'
          className={classes.outputTab}
          data-channel='commit'
          aria-pressed={props.channel === 'commit'}
          onClick={() => props.onSelectChannel('commit')}
        >
          {t('output.tabCommit')}
        </button>
        <button
          type='button'
          className={classes.outputTab}
          data-channel='plugin'
          aria-pressed={props.channel === 'plugin'}
          onClick={() => props.onSelectChannel('plugin')}
        >
          {t('output.tabPlugin')}
        </button>
      </div>
      {props.truncated && props.lines.length > 0 ? (
        <div className={classes.outputTruncated} role='status'>
          {t('output.truncated')}
        </div>
      ) : null}
      {props.failure !== null && props.lines.length > 0 ? failureNote : null}
      {/* biome-ignore lint/a11y/noNoninteractiveTabindex: focus lets keyboard users scroll the log. */}
      <div className={classes.outputBody} ref={bodyRef} tabIndex={0}>
        {body}
      </div>
    </div>
  )
}
