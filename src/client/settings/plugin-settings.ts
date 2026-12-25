/**
 * Pure rules of the plugin settings form.
 *
 * The form edits the `aiCommit` section, whose values arrive from the Host's
 * settings mirror, and the `diff.lineWrap` display preference. These helpers
 * turn a mirror value into complete settings, compare a draft with what is
 * saved, and describe the edits a save or a reset sends; none of them touches
 * React or a request.
 */
import {
  DIFF_PREFERENCE_DEFAULTS,
  DIFF_PREFERENCE_SECTION,
  readDiffPreference,
} from '../diff-preference.ts'
import type { AiCommitLimits, AiCommitSettings } from '../types/domain.ts'
import type { ConfigFormOp } from '../types/dsh.ts'

/** Configuration section the AI commit settings live in. */
export const AI_COMMIT_SECTION = 'aiCommit'

/** Settings used for a field the mirror does not carry. */
export const AI_COMMIT_DEFAULTS: AiCommitSettings = {
  language: 'auto',
  route: 'session',
  provider: '',
  model: '',
  scope: 'all',
  instructions: '',
}

/** Settings the form edits across both configuration sections. */
export interface PluginSettings extends AiCommitSettings {
  /** Wrap diff lines wider than the pane instead of scrolling horizontally. */
  readonly lineWrap: boolean
}

/** Settings used for fields the mirror does not carry. */
export const PLUGIN_SETTINGS_DEFAULTS: PluginSettings = {
  ...AI_COMMIT_DEFAULTS,
  lineWrap: DIFF_PREFERENCE_DEFAULTS.lineWrap,
}

/** Limits enforced before the preview answered; the Host owns the real ones. */
export const AI_COMMIT_FALLBACK_LIMITS: AiCommitLimits = {
  provider: 200,
  model: 200,
  instructions: 2_000,
}

/** Field of a draft that cannot be saved yet. */
export type AiCommitInvalidField = 'instructions' | 'model' | 'provider'

/** Why one field of a draft cannot be saved yet. */
export type AiCommitInvalidReason = 'long' | 'missing'

/** One field of a draft the Host would refuse, and why. */
export interface AiCommitInvalid {
  /** Field the note belongs under. */
  readonly field: AiCommitInvalidField
  /** Whether the value is missing or over its limit. */
  readonly reason: AiCommitInvalidReason
}

const LANGUAGES = ['auto', 'zh', 'en']
const ROUTES = ['session', 'default', 'custom']
const SCOPES = ['all', 'staged']
const FIELDS: readonly (keyof PluginSettings)[] = [
  'language',
  'route',
  'provider',
  'model',
  'scope',
  'instructions',
  'lineWrap',
]
const SECTION_OF: Readonly<Record<keyof PluginSettings, string>> = {
  language: AI_COMMIT_SECTION,
  route: AI_COMMIT_SECTION,
  provider: AI_COMMIT_SECTION,
  model: AI_COMMIT_SECTION,
  scope: AI_COMMIT_SECTION,
  instructions: AI_COMMIT_SECTION,
  lineWrap: DIFF_PREFERENCE_SECTION,
}

/**
 * Read one enumerated field.
 * @param value - mirror value.
 * @param allowed - accepted members.
 * @param fallback - member used for anything else.
 * @returns the member `value` names, or `fallback`.
 */
function memberOf<Value extends string>(
  value: unknown,
  allowed: readonly string[],
  fallback: Value,
): Value {
  return typeof value === 'string' && allowed.includes(value) ? (value as Value) : fallback
}

/**
 * Read one text field the way the Host stores it: trimmed.
 * @param value - mirror value.
 * @returns the trimmed text, or the empty string.
 */
function textOf(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

/**
 * Complete one AI commit settings object from a mirror value.
 * @param value - namespace value, or anything else.
 * @returns complete AI commit settings.
 */
function aiCommitSettingsOf(value: unknown): AiCommitSettings {
  if (value === null || typeof value !== 'object') return { ...AI_COMMIT_DEFAULTS }
  const section = (value as { readonly aiCommit?: unknown }).aiCommit
  if (section === null || typeof section !== 'object') return { ...AI_COMMIT_DEFAULTS }
  const candidate = section as Partial<Record<keyof AiCommitSettings, unknown>>
  return {
    language: memberOf(candidate.language, LANGUAGES, AI_COMMIT_DEFAULTS.language),
    route: memberOf(candidate.route, ROUTES, AI_COMMIT_DEFAULTS.route),
    provider: textOf(candidate.provider),
    model: textOf(candidate.model),
    scope: memberOf(candidate.scope, SCOPES, AI_COMMIT_DEFAULTS.scope),
    instructions: textOf(candidate.instructions),
  }
}

/**
 * Complete one settings object from a mirror value.
 *
 * The mirror projects the whole namespace, so the sections sit under
 * `aiCommit` and `diff`; a value of another shape yields the defaults.
 * @param value - namespace value, or anything else.
 * @returns complete plugin settings.
 */
export function settingsOf(value: unknown): PluginSettings {
  return {
    ...aiCommitSettingsOf(value),
    lineWrap: readDiffPreference(value).lineWrap,
  }
}

/**
 * Compare two settings objects field by field.
 * @param left - one settings object.
 * @param right - the other.
 * @returns true when every field matches.
 */
export function sameSettings(left: PluginSettings, right: PluginSettings): boolean {
  return FIELDS.every((field) => sameField(left, right, field))
}

/**
 * Compare one field of two settings objects the way a save compares them.
 * @param left - one settings object.
 * @param right - the other.
 * @param field - the field to compare.
 * @returns true when the field would not be written.
 */
export function sameField<Field extends keyof PluginSettings>(
  left: PluginSettings,
  right: PluginSettings,
  field: Field,
): boolean {
  const value = left[field]
  const other = right[field]
  return typeof value === 'string' && typeof other === 'string'
    ? value.trim() === other.trim()
    : value === other
}

/**
 * Check one field of a draft against the value it falls back to.
 * @param draft - settings the user edited.
 * @param field - the field to check.
 * @returns true when the field still holds its default.
 */
export function isDefaultField<Field extends keyof PluginSettings>(
  draft: PluginSettings,
  field: Field,
): boolean {
  return sameField(draft, PLUGIN_SETTINGS_DEFAULTS, field)
}

/**
 * Describe the edits that turn the saved settings into the draft.
 * @param saved - settings the Host holds.
 * @param draft - settings the user edited.
 * @returns one `set` operation per changed field; empty when nothing changed.
 */
export function saveOperations(saved: PluginSettings, draft: PluginSettings): ConfigFormOp[] {
  const next: PluginSettings = {
    ...draft,
    provider: draft.provider.trim(),
    model: draft.model.trim(),
    instructions: draft.instructions.trim(),
  }
  const operations: ConfigFormOp[] = []
  for (const field of FIELDS) {
    if (next[field] === saved[field]) continue
    operations.push({ op: 'set', path: [SECTION_OF[field], field], value: next[field] })
  }
  return operations
}

/**
 * Describe the edits that drop both edited sections, so every field inherits
 * again.
 * @returns one `unset` operation per section the page edits.
 */
export function resetOperations(): ConfigFormOp[] {
  return [
    { op: 'unset', path: [AI_COMMIT_SECTION] },
    { op: 'unset', path: [DIFF_PREFERENCE_SECTION] },
  ]
}

/**
 * Count the characters the Host counts: the trimmed text's code points.
 * @param value - draft text.
 * @returns the number of characters the value would be stored with.
 */
export function storedLength(value: string): number {
  return Array.from(value.trim()).length
}

/**
 * Check a draft against what the Host accepts.
 * @param draft - settings the user edited.
 * @param limits - longest values the Host schema accepts.
 * @returns the first field the Host would refuse and why, or null.
 */
export function invalidReason(
  draft: AiCommitSettings,
  limits: AiCommitLimits,
): AiCommitInvalid | null {
  if (draft.route === 'custom') {
    if (draft.provider.trim() === '') return { field: 'provider', reason: 'missing' }
    if (draft.model.trim() === '') return { field: 'model', reason: 'missing' }
  }
  if (storedLength(draft.provider) > limits.provider) return { field: 'provider', reason: 'long' }
  if (storedLength(draft.model) > limits.model) return { field: 'model', reason: 'long' }
  if (storedLength(draft.instructions) > limits.instructions)
    return { field: 'instructions', reason: 'long' }
  return null
}
