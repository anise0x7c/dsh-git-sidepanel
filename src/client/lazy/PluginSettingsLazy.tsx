/**
 * Lazy wrapper for the plugin settings chunk.
 */

import * as React from 'react'
import type { PluginSettingsProps } from '../settings/PluginSettings.tsx'
import { showsPluginSettings } from '../settings-target.ts'
import { ChunkBoundary, ChunkFallback, useChunk } from './chunk.tsx'
import type { ChunkRequire } from './require.ts'

declare const require: ChunkRequire

/** Exports of the plugin settings chunk. */
interface SettingsChunkModule {
  readonly CSS: string
  readonly PluginSettings: React.ComponentType<PluginSettingsProps>
}

/** Ask the module loader for the settings chunk. */
function loadSettingsChunk(): Promise<SettingsChunkModule> {
  return require.async('./client.settings.js') as Promise<SettingsChunkModule>
}

/**
 * Render the plugin settings form after its chunk arrives, and nothing for a
 * Plugins surface that is not this plugin's own settings.
 * @param props - slot props forwarded unchanged to the real settings form.
 * @returns the loading placeholder, retry state or null for another surface.
 */
export function LazyPluginSettings(props: PluginSettingsProps): React.ReactElement | null {
  if (!showsPluginSettings(props)) return null
  return <LazyPluginSettingsBody {...props} />
}

/**
 * Load and render the plugin settings chunk for a matching surface.
 * @param props - slot props forwarded unchanged to the real settings form.
 * @returns the loading placeholder, retry state or the real settings form.
 */
function LazyPluginSettingsBody(props: PluginSettingsProps): React.ReactElement {
  const { state, retry } = useChunk(loadSettingsChunk)
  if (state.status === 'loading') return <ChunkFallback t={props.t} failed={false} />
  if (state.status === 'failed') return <ChunkFallback t={props.t} failed onRetry={retry} />
  return (
    <ChunkBoundary
      styleKey='settings'
      css={state.module.CSS}
      component={state.module.PluginSettings}
      props={props}
    />
  )
}
