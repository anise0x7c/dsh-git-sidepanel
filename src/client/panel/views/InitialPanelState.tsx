import * as React from 'react'
import { errorText } from '../../git/format.ts'
import { AlertIcon, GitBranchIcon } from '../../icons.tsx'
import controls from '../../styles/controls.module.css'
import { cx } from '../../styles/cx.ts'
import type { Failure } from '../../types/domain.ts'
import type { LocaleBinder } from '../../types/dsh.ts'
import { EmptyState } from '../feedback.tsx'

/** Initial or missing-repository state; null means that the split owns the body. */
export type InitialPanelPhase =
  | { readonly kind: 'loading' }
  | { readonly kind: 'failure'; readonly failure: Failure }
  | { readonly kind: 'no-repository' }

/** Loading takes priority before the first status; later failures don't replace the split. */
export function initialPanelPhase(input: {
  readonly loading: boolean
  readonly hasStatus: boolean
  readonly hasRepository: boolean
  readonly failure: Failure | null
}): InitialPanelPhase | null {
  if (input.hasStatus) return input.hasRepository ? null : { kind: 'no-repository' }
  if (input.loading) return { kind: 'loading' }
  return input.failure === null ? null : { kind: 'failure', failure: input.failure }
}

interface InitialPanelStateProps {
  readonly phase: InitialPanelPhase
  readonly t: LocaleBinder
  readonly sessionDirectory: string | undefined
  readonly onRetry: () => void
  readonly onRefresh: () => void
  /** Open the New Repository form; only the missing-repository state offers it. */
  readonly onInit?: () => void
  /** Open the Clone... form; only the missing-repository state offers it. */
  readonly onClone?: () => void
}

/** Explain what the pane is waiting for and provide the relevant action. */
export function InitialPanelState({
  phase,
  t,
  sessionDirectory,
  onRetry,
  onRefresh,
  onInit,
  onClone,
}: InitialPanelStateProps): React.ReactElement {
  if (phase.kind === 'loading')
    return <EmptyState icon={<GitBranchIcon size={26} />} title={t('loading')} />
  const missingRepo = phase.kind === 'no-repository'
  const unavailable = phase.kind === 'failure' && phase.failure.code === 'git-unavailable'
  return (
    <EmptyState
      icon={missingRepo ? <GitBranchIcon size={26} /> : <AlertIcon size={26} />}
      title={t(missingRepo ? 'noRepo.title' : unavailable ? 'gitUnavailable.title' : 'error.title')}
      desc={
        missingRepo
          ? t('noRepo.desc', { path: sessionDirectory ?? '' })
          : unavailable
            ? t('gitUnavailable.desc')
            : errorText(t, phase.failure)
      }
      action={
        missingRepo ? (
          <>
            {onInit === undefined ? null : (
              <button
                type='button'
                className={cx(controls.btn, controls.btnPrimary)}
                onClick={onInit}
              >
                {t('scm.init')}
              </button>
            )}
            {onClone === undefined ? null : (
              <button
                type='button'
                className={cx(controls.btn, controls.btnGhost)}
                onClick={onClone}
              >
                {t('scm.clone')}
              </button>
            )}
            <button
              type='button'
              className={cx(controls.btn, controls.btnGhost)}
              onClick={onRefresh}
            >
              {t('refresh')}
            </button>
          </>
        ) : (
          <button type='button' className={cx(controls.btn, controls.btnGhost)} onClick={onRetry}>
            {t('retry')}
          </button>
        )
      }
    />
  )
}
