/**
 * The unified-diff tab body.
 */

import * as React from 'react'
import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { bindRepository, toFailure } from '../data/caller.ts'
import type { DiffPreferenceSource } from '../diff-preference.ts'
import { baseName, errorText } from '../git/format.ts'
import { ArrowUpRightIcon, FileIcon, RefreshIcon } from '../icons.tsx'
import { menuTarget } from '../menu/trigger.ts'
import { IconButton } from '../panel/controls.tsx'
import { EmptyState } from '../panel/feedback.tsx'
import { useFailureToasts } from '../panel/hooks/useFailureToasts.ts'
import { usePanelWiring } from '../panel/menu.ts'
import controls from '../styles/controls.module.css'
import { cx } from '../styles/cx.ts'
import type { Notify } from '../toast/notify.ts'
import type {
  ConflictBlockChoice,
  ConflictBlockInfo,
  DiffResult,
  Failure,
  RepositoriesResult,
} from '../types/domain.ts'
import type { LocaleBinder, TabInfoHook, UseContextMenu } from '../types/dsh.ts'
import classes from './DiffPanel.module.css'
import { diffFileAddress } from './file-preview.ts'
import { renderDiff } from './render.tsx'

/** Props of the diff tab body. */
export interface DiffPanelProps {
  /** Session the tab is bound to. */
  readonly sessionId: string
  /** Locale binder. */
  readonly t: LocaleBinder
  /** Slot-owned tab information hook. */
  readonly useTabInfo: TabInfoHook
  /** Host context-menu trigger hook from the slot's root props. */
  readonly useContextMenu?: UseContextMenu
  /** Host notification callback injected by this registration's Slot face. */
  readonly notify: Notify
  /** Profile-backed display preferences this tab follows. */
  readonly diffPreference: DiffPreferenceSource
}

/** One phase of the diff read. */
type DiffPhase = 'loading' | 'empty' | 'ready' | 'error'

/** Diff-panel state. */
interface DiffState {
  /** Which part of the read the body should show. */
  readonly phase: DiffPhase
  /** Parsed diff once ready. */
  readonly diff: DiffResult | null
  /** Failed diff read. */
  readonly failure: Failure | null
}

/**
 * Render the unified-diff tab body for one Session.
 * @param props - slot props.
 * @returns the diff tab element.
 */
export function DiffPanel(props: DiffPanelProps): React.ReactElement {
  const sessionId = props.sessionId
  const t = props.t
  const preference = useSyncExternalStore(
    props.diffPreference.subscribe,
    props.diffPreference.getSnapshot,
    props.diffPreference.getSnapshot,
  )
  const lineWrap = preference.preference.lineWrap
  const tabInfo = props.useTabInfo()
  const tab = tabInfo.tab
  const params = tab.navigation?.params ?? {}
  const revision = tab.navigation?.revision ?? 0
  const { call: sessionCall, menuTrigger } = usePanelWiring({
    sessionId,
    useContextMenu: props.useContextMenu,
  })
  const [state, setState] = useState<DiffState>({ phase: 'loading', diff: null, failure: null })
  const [reload, setReload] = useState(0)
  const [pendingAction, setPendingAction] = useState<{
    readonly id: number
    readonly index: number
    readonly scope: string
  } | null>(null)
  const actionIdRef = useRef(0)
  // Bumped by an explicit retry so a retry that fails again reports a fresh
  // notice even when the loading render never cleared the previous failure.
  const [retryGeneration, setRetryGeneration] = useState(0)
  const retry = (): void => {
    setRetryGeneration((value) => value + 1)
    setReload((value) => value + 1)
  }
  useFailureToasts(
    [
      {
        key: 'diff',
        failure: state.phase === 'error' ? state.failure : null,
        text: errorText(t, state.failure),
        generation: retryGeneration,
        action: {
          label: t('retry'),
          run: retry,
        },
      },
    ],
    props.notify,
  )

  const path = typeof params.path === 'string' && params.path !== '' ? params.path : null
  const repoId = typeof params.repoId === 'string' && params.repoId !== '' ? params.repoId : null
  const commit = typeof params.commit === 'string' && params.commit !== '' ? params.commit : null
  const origPath =
    typeof params.origPath === 'string' && params.origPath !== '' ? params.origPath : undefined
  const cwd = typeof params.cwd === 'string' && params.cwd !== '' ? params.cwd : undefined
  const repositoryKey =
    typeof params.repositoryKey === 'string' && params.repositoryKey !== ''
      ? params.repositoryKey
      : undefined
  // The tab stays bound to its originating repository; a rediscovered entry
  // with the same canonical root may replace an identity the Host forgot.
  const originRoot = repositoryKey ?? cwd
  const call = useMemo(
    () => (repoId === null ? null : bindRepository(sessionCall, repoId)),
    [sessionCall, repoId],
  )
  const staged = params.staged === true
  const untracked = params.untracked === true
  const writeScope = `${repoId ?? ''}\u0000${path ?? ''}`
  const resolvingBlock =
    pendingAction !== null && pendingAction.scope === writeScope ? pendingAction.index : null
  const writeScopeRef = useRef(writeScope)
  const mountedRef = useRef(true)
  useLayoutEffect(() => {
    writeScopeRef.current = writeScope
  }, [writeScope])
  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
    }
  }, [])
  // revision and reload are refetch triggers, not reads.
  // biome-ignore lint/correctness/useExhaustiveDependencies: listed so a new revision or retry refetches.
  useEffect(() => {
    if (path === null) {
      setState({ phase: 'empty', diff: null, failure: null })
      return undefined
    }
    if (call === null) {
      setState({ phase: 'error', diff: null, failure: { code: 'repository-not-found' } })
      return undefined
    }
    let cancelled = false
    const controller = new AbortController()
    setState({ phase: 'loading', diff: null, failure: null })
    const payload = {
      path,
      staged,
      untracked,
      ...(commit === null ? {} : { commit }),
      ...(origPath === undefined ? {} : { origPath }),
    }
    const options = { signal: controller.signal }
    const readDiff = async (): Promise<DiffResult> => {
      try {
        return await call('diff', payload, options)
      } catch (error) {
        const failed = error
        if (
          failed === null ||
          typeof failed !== 'object' ||
          (failed as { readonly code?: unknown }).code !== 'repository-not-found' ||
          originRoot === undefined
        ) {
          throw failed
        }
        let value: RepositoriesResult
        try {
          value = await sessionCall('repositories', undefined, options)
        } catch {
          throw failed
        }
        const match = Array.isArray(value.repositories)
          ? value.repositories.find((entry) => entry.root === originRoot)
          : undefined
        if (match === undefined) throw failed
        try {
          return await bindRepository(sessionCall, match.repoId)('diff', payload, options)
        } catch {
          throw failed
        }
      }
    }
    void readDiff()
      .then((diff) => {
        if (!cancelled && !controller.signal.aborted)
          setState({ phase: 'ready', diff, failure: null })
      })
      .catch((failure: unknown) => {
        if (!cancelled && !controller.signal.aborted)
          setState({ phase: 'error', diff: null, failure: toFailure(failure) })
      })
    return () => {
      cancelled = true
      controller.abort()
    }
  }, [call, sessionCall, originRoot, path, staged, untracked, origPath, commit, revision, reload])

  const badgeKind =
    commit !== null ? 'commit' : untracked ? 'untracked' : staged ? 'staged' : 'unstaged'
  const badgeLabel =
    commit !== null
      ? t('diff.commit', {
          hash:
            typeof params.shortOid === 'string' && params.shortOid !== ''
              ? params.shortOid
              : commit.slice(0, 7),
        })
      : badgeKind === 'untracked'
        ? t('diff.untracked')
        : badgeKind === 'staged'
          ? t('diff.staged')
          : t('diff.unstaged')
  const headerMenu =
    menuTrigger === null || path === null
      ? null
      : menuTrigger(
          menuTarget(sessionId, 'diff', { path, ...(cwd === undefined ? {} : { cwd }) }),
          {
            tabIndex: -1,
            'aria-haspopup': 'menu',
            title: t('menu.hint'),
          },
        )
  const previewRoot = repositoryKey ?? cwd
  const canOpenPreview = path !== null && typeof tab.actions.openResource === 'function'
  const openPreview = (): void => {
    if (path === null) return
    try {
      const address = diffFileAddress(sessionId, previewRoot, path)
      const pane = tabInfo.panel
      tab.actions.openResource(address, pane.isFloating ? undefined : { paneId: pane.id })
    } catch (error) {
      console.warn('[git-sidepanel] file preview open failed', error)
      props.notify(t('diff.openPreviewFailed'), false)
    }
  }
  const resolveConflictBlock = (block: ConflictBlockInfo, choice: ConflictBlockChoice): void => {
    if (call === null || path === null || resolvingBlock !== null) return
    const scope = writeScope
    const actionId = actionIdRef.current + 1
    actionIdRef.current = actionId
    setPendingAction({ id: actionId, index: block.index, scope })
    void call('resolve-conflict-block', {
      path,
      index: block.index,
      startLine: block.startLine,
      marker: block.marker,
      choice,
    })
      .then(() => {
        if (!mountedRef.current || writeScopeRef.current !== scope) return
        setReload((value) => value + 1)
      })
      .catch((error: unknown) => {
        if (!mountedRef.current || writeScopeRef.current !== scope) return
        const failure = toFailure(error)
        props.notify(errorText(t, failure), false)
        if (
          failure.code === 'conflict-block-stale' ||
          failure.code === 'not-unmerged' ||
          failure.code === 'conflict-markers'
        ) {
          setReload((value) => value + 1)
        }
      })
      .finally(() => {
        if (!mountedRef.current) return
        setPendingAction((current) =>
          current !== null && current.id === actionId ? null : current,
        )
      })
  }
  const rawOrigPath = params.origPath
  const header =
    path !== null ? (
      <div className={classes.diffHeader} {...(headerMenu ?? {})}>
        <span className={classes.diffPath}>
          <span className={classes.diffNameRow}>
            <span className={classes.diffName}>{baseName(path)}</span>
            {canOpenPreview ? (
              <IconButton
                className={cx(classes.diffPreviewButton)}
                label={t('diff.openPreview')}
                title={t('diff.openPreview')}
                onClick={openPreview}
              >
                <ArrowUpRightIcon size={14} />
              </IconButton>
            ) : null}
          </span>
          {rawOrigPath === undefined || rawOrigPath === null || rawOrigPath === '' ? null : (
            <span className={classes.diffFrom}>
              {t('diff.from', { path: String(rawOrigPath) })}
            </span>
          )}
        </span>
        <span className={classes.diffBadge} data-kind={badgeKind}>
          {badgeLabel}
        </span>
        {state.phase === 'ready' && state.diff !== null && state.diff.binary !== true ? (
          <span className={classes.diffStats}>
            <span className={classes.diffAdd}>{`+${state.diff.additions}`}</span>
            <span className={classes.diffDel}>{`\u2212${state.diff.deletions}`}</span>
          </span>
        ) : null}
        <IconButton label={t('diff.refresh')} title={t('diff.refresh')} onClick={retry}>
          <RefreshIcon size={14} />
        </IconButton>
      </div>
    ) : null

  let content: React.ReactNode
  let gutterDigits = 0
  if (path === null) {
    content = (
      <EmptyState icon={<FileIcon size={26} />} title={t('diff.title')} desc={t('diff.pick')} />
    )
  } else if (state.phase === 'loading') {
    content = <div className={classes.diffNote}>{t('diff.loading')}</div>
  } else if (state.phase === 'error') {
    // The failure text and warning icon belong to the Toast; this note keeps a
    // retry control in the tab after the notice fades.
    content = (
      <div className={classes.diffNote}>
        {t('diff.error')}{' '}
        <button type='button' className={controls.linkBtn} onClick={retry}>
          {t('retry')}
        </button>
      </div>
    )
  } else {
    const canResolve = call !== null && path !== null && commit === null && !staged && !untracked
    const rendered = renderDiff(
      t,
      state.diff,
      canResolve ? { resolveConflictBlock, resolvingBlock } : {},
    )
    content = rendered.content
    gutterDigits = rendered.gutterDigits
  }

  return (
    <div className={classes.diffRoot} data-dsh-git-sidepanel-diff=''>
      {header}
      <div
        className={classes.diffBody}
        data-line-wrap={lineWrap ? 'true' : 'false'}
        style={
          gutterDigits > 0
            ? ({ '--dshgg-diff-gutter-digits': String(gutterDigits) } as React.CSSProperties)
            : undefined
        }
      >
        {content}
      </div>
    </div>
  )
}
