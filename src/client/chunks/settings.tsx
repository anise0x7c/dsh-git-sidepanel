/**
 * Plugin settings chunk: the row settings page and its feature stylesheet.
 */

import { css as pluginSettings } from '../settings/PluginSettings.module.css'

export { PluginSettings } from '../settings/PluginSettings.tsx'

/** Settings-only stylesheet installed while a loaded settings page is mounted. */
export const CSS = pluginSettings
