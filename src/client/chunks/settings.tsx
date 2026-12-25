/**
 * Plugin settings chunk: the settings form and its feature stylesheet.
 */

import { css as pluginSettings } from '../settings/PluginSettings.module.css'

export { PluginSettings } from '../settings/PluginSettings.tsx'

/** Settings-only stylesheet installed while a loaded settings form is mounted. */
export const CSS = pluginSettings
