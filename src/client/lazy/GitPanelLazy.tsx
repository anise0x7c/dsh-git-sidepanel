/**
 * Lazy wrapper for the source-control panel chunk.
 */

import * as React from 'react'
import type { GitPanelProps } from '../panel/GitPanel.tsx'
import { ChunkBoundary, ChunkFallback, useChunk } from './chunk.tsx'
import type { ChunkRequire } from './require.ts'

declare const require: ChunkRequire

/** Exports of the source-control panel chunk. */
interface PanelChunkModule {
  readonly CSS: string
  readonly GitPanel: React.ComponentType<GitPanelProps>
}

/** Ask the module loader for the panel chunk. */
function loadPanelChunk(): Promise<PanelChunkModule> {
  return require.async('./client.panel.js') as Promise<PanelChunkModule>
}

/**
 * Render the source-control tab body after its chunk arrives.
 * @param props - slot props forwarded unchanged to the real panel.
 * @returns the loading placeholder, retry state or the real panel.
 */
export function LazyGitPanel(props: GitPanelProps): React.ReactElement {
  const { state, retry } = useChunk(loadPanelChunk)
  if (state.status === 'loading') return <ChunkFallback t={props.t} failed={false} />
  if (state.status === 'failed') return <ChunkFallback t={props.t} failed onRetry={retry} />
  return (
    <ChunkBoundary
      styleKey='panel'
      css={state.module.CSS}
      component={state.module.GitPanel}
      props={props}
    />
  )
}
