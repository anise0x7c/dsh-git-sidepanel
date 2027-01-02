/**
 * Decide whether the plugin settings form belongs on the bundle detail page
 * rendering it. The Settings tab passes the page's subject, so the form shows
 * only for this plugin's own bundle.
 */

import { PACKAGE_ID } from './constants.ts'
import type { PluginsSubject } from './types/dsh.ts'

/**
 * Check whether the settings form should render for this bundle subject.
 * @param subject - subject of the open bundle detail page.
 * @returns true when the page belongs to this plugin's bundle.
 */
export function showsPluginSettings(subject: PluginsSubject | undefined): boolean {
  return subject?.kind === 'bundle' && subject.pkg.name === PACKAGE_ID
}
