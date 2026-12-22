/**
 * Lazy wrapper for the unified-diff panel chunk.
 */

import * as React from 'react'
import type { DiffPanelProps } from '../diff/DiffPanel.tsx'
import { ChunkBoundary, ChunkFallback, useChunk } from './chunk.tsx'
import type { ChunkRequire } from './require.ts'

declare const require: ChunkRequire

/** Exports of the unified-diff chunk. */
interface DiffChunkModule {
  readonly CSS: string
  readonly DiffPanel: React.ComponentType<DiffPanelProps>
}

/** Ask the module loader for the diff chunk. */
function loadDiffChunk(): Promise<DiffChunkModule> {
  return require.async('./client.diff.js') as Promise<DiffChunkModule>
}

/**
 * Render the diff tab body after its chunk arrives.
 * @param props - slot props forwarded unchanged to the real diff panel.
 * @returns the loading placeholder, retry state or the real diff panel.
 */
export function LazyDiffPanel(props: DiffPanelProps): React.ReactElement {
  const { state, retry } = useChunk(loadDiffChunk)
  if (state.status === 'loading') return <ChunkFallback t={props.t} failed={false} />
  if (state.status === 'failed') return <ChunkFallback t={props.t} failed onRetry={retry} />
  return (
    <ChunkBoundary
      styleKey='diff'
      css={state.module.CSS}
      component={state.module.DiffPanel}
      props={props}
    />
  )
}
