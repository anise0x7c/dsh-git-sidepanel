/**
 * Lazy wrapper for the AI commit settings chunk.
 */

import * as React from 'react'
import type { AiCommitSettingsProps } from '../settings/AiCommitSettings.tsx'
import { ChunkBoundary, ChunkFallback, useChunk } from './chunk.tsx'
import type { ChunkRequire } from './require.ts'

declare const require: ChunkRequire

/** Exports of the AI commit settings chunk. */
interface SettingsChunkModule {
  readonly CSS: string
  readonly AiCommitSettings: React.ComponentType<AiCommitSettingsProps>
}

/** Ask the module loader for the settings chunk. */
function loadSettingsChunk(): Promise<SettingsChunkModule> {
  return require.async('./client.settings.js') as Promise<SettingsChunkModule>
}

/**
 * Render the AI commit settings page after its chunk arrives.
 * @param props - slot props forwarded unchanged to the real settings component.
 * @returns the loading placeholder, retry state or the real settings page.
 */
export function LazyAiCommitSettings(props: AiCommitSettingsProps): React.ReactElement {
  const { state, retry } = useChunk(loadSettingsChunk)
  if (state.status === 'loading') return <ChunkFallback t={props.t} failed={false} />
  if (state.status === 'failed') return <ChunkFallback t={props.t} failed onRetry={retry} />
  return (
    <ChunkBoundary
      styleKey='settings'
      css={state.module.CSS}
      component={state.module.AiCommitSettings}
      props={props}
    />
  )
}
