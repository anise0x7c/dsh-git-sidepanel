/**
 * Plugin configuration: the schema DSH validates the loader row with and the
 * settings page edits live.
 *
 * `aiCommit` and `changes` are volatile objects, so a saved setting reaches the
 * running plugin through its stable reference instead of restarting it: the Host
 * half keeps its routes, watchers and output channels while the values change.
 * The settings service only projects volatile fields into a form, which is why
 * the whole sections are declared live rather than field by field.
 *
 * The Host half reads `aiCommit` for every generation. `changes` is the browser
 * half's own record — the file view and display order the Workspace menu
 * selects — which the panel reads and writes through the Host's settings
 * mirror; it is declared here because that mirror projects this schema.
 */
import z from '@deepseek-ai/schemastery'
import { AI_COMMIT_LIMITS } from './ai-commit-settings.ts'

/** Configuration schema of the bundle's loader row. */
export const Config = z.object({
  aiCommit: z
    .object({
      language: z.union(['auto', 'zh', 'en']).default('auto'),
      route: z.union(['session', 'default', 'custom']).default('session'),
      provider: z.string().max(AI_COMMIT_LIMITS.provider).default(''),
      model: z.string().max(AI_COMMIT_LIMITS.model).default(''),
      scope: z.union(['all', 'staged']).default('all'),
      instructions: z.string().max(AI_COMMIT_LIMITS.instructions).default(''),
    })
    .volatile(),
  changes: z
    .object({
      view: z.union(['list', 'tree']).default('list'),
      sort: z.union(['path', 'name', 'status']).default('path'),
    })
    .volatile(),
})

/** Resolved configuration the loader passes to `apply`. */
export interface PluginConfig {
  /**
   * AI commit-message settings. A volatile field resolves to a stable
   * reference whose `get()` returns the current value; a Host without live
   * references passes the plain section, and an older caller passes nothing.
   * `ai-commit-settings.ts` reads all three shapes.
   */
  readonly aiCommit?: unknown
}
