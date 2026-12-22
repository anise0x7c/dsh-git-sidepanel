/**
 * Shared machinery of the lazy panel wrappers.
 *
 * Each wrapper requests its package-local chunk on first mount, keeps the
 * slot props untouched, and renders a localized loading or failure state while
 * the request is pending or rejected. The loaded real component owns the
 * chunk's CSS lease for as long as it is mounted, so the stylesheet exists
 * only while that surface does. A request that settles after unmount is
 * ignored; retrying starts one fresh request.
 */

import * as React from 'react'
import { useCallback, useEffect, useLayoutEffect, useState } from 'react'
import controls from '../styles/controls.module.css'
import states from '../styles/states.module.css'
import { installStyles, type StyleKey } from '../styles.ts'
import type { LocaleBinder } from '../types/dsh.ts'

/** Lifecycle of one lazily requested chunk module. */
export type ChunkState<Module> =
  | { readonly status: 'loading' }
  | { readonly status: 'ready'; readonly module: Module }
  | { readonly status: 'failed' }

/** Result of {@link useChunk}. */
export interface ChunkLoad<Module> {
  /** Current load state. */
  readonly state: ChunkState<Module>
  /** Request the chunk again after a failure. */
  readonly retry: () => void
}

/**
 * Request one chunk when the wrapper first mounts.
 * @param loader - stable loader that calls the literal `require.async`.
 * @returns the current state and a retry callback.
 */
export function useChunk<Module>(loader: () => Promise<Module>): ChunkLoad<Module> {
  const [state, setState] = useState<ChunkState<Module>>({ status: 'loading' })
  const [attempt, setAttempt] = useState(0)
  // biome-ignore lint/correctness/useExhaustiveDependencies: attempt is the retry generation that starts a fresh request.
  useEffect(() => {
    let live = true
    const load = async (): Promise<void> => {
      try {
        const module = await loader()
        if (live) setState({ status: 'ready', module })
      } catch {
        if (live) setState({ status: 'failed' })
      }
    }
    void load()
    return () => {
      live = false
    }
  }, [loader, attempt])
  const retry = useCallback(() => {
    setState({ status: 'loading' })
    setAttempt((value) => value + 1)
  }, [])
  return { state, retry }
}

/** Props of the loading and failure placeholder. */
export interface ChunkFallbackProps {
  /** Locale binder supplied by the slot. */
  readonly t: LocaleBinder
  /** Whether the request failed instead of still loading. */
  readonly failed: boolean
  /** Retry callback shown with the failure state. */
  readonly onRetry?: () => void
}

/**
 * Render the localized loading or failure state of a lazy chunk.
 * @param props - locale, failure flag and retry callback.
 * @returns the placeholder element.
 */
export function ChunkFallback(props: ChunkFallbackProps): React.ReactElement {
  if (!props.failed) {
    return (
      <div className={states.state} role='status' aria-live='polite'>
        <p className={states.stateTitle}>{props.t('lazy.loading')}</p>
      </div>
    )
  }
  return (
    <div className={states.state} role='alert'>
      <p className={states.stateTitle}>{props.t('lazy.failed')}</p>
      <div className={states.stateAction}>
        <button
          type='button'
          className={controls.btn}
          onClick={() => {
            props.onRetry?.()
          }}
        >
          {props.t('lazy.retry')}
        </button>
      </div>
    </div>
  )
}

/** Props of one mounted real component owned by a loaded chunk. */
export interface ChunkBoundaryProps<Props extends object> {
  /** Style lease key the chunk stylesheet belongs to. */
  readonly styleKey: StyleKey
  /** Chunk stylesheet text exported by the chunk module. */
  readonly css: string
  /** Real component exported by the chunk module. */
  readonly component: React.ComponentType<Props>
  /** Slot props forwarded unchanged. */
  readonly props: Props
}

/**
 * Mount one loaded chunk component and hold its stylesheet for its lifetime.
 * @param props - lease key, chunk CSS, real component and its props.
 * @returns the real component element.
 */
export function ChunkBoundary<Props extends object>(
  props: ChunkBoundaryProps<Props>,
): React.ReactElement {
  useLayoutEffect(() => installStyles(props.styleKey, props.css), [props.styleKey, props.css])
  const Component = props.component
  return <Component {...props.props} />
}
