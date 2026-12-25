/**
 * Decide whether the plugin settings form belongs on the Plugins surface
 * rendering it. The bundle detail page's Settings tab passes the bundle
 * subject, so the form shows only for this plugin's own bundle; the legacy
 * row configuration page passes a view, so the form shows only in its page
 * view.
 */

import { PACKAGE_ID } from './constants.ts'
import type { PluginsSubject } from './types/dsh.ts'

/** Props that identify one Plugins surface rendering the settings form. */
export interface PluginSettingsTarget {
  /** Subject of the open bundle detail page, on hosts with the Settings tab. */
  readonly subject?: PluginsSubject
  /** Requested view on the legacy component row configuration page. */
  readonly view?: 'summary' | 'page'
}

/**
 * Check whether the settings form should render on this Plugins surface.
 * @param target - the surface's identifying props.
 * @returns true when the surface belongs to this plugin's settings form.
 */
export function showsPluginSettings(target: PluginSettingsTarget): boolean {
  if (target.subject !== undefined) {
    return target.subject.kind === 'bundle' && target.subject.pkg.name === PACKAGE_ID
  }
  return target.view === 'page'
}
