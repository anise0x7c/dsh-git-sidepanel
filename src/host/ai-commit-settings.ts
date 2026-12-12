/**
 * AI commit-message settings: their defaults, limits and tolerant reading.
 *
 * The loader row validates its configuration against the schema in
 * `config.ts`, so a running plugin only ever sees valid values. This module is
 * the second line: it turns whatever `apply` received (a live reference, a
 * plain object from a Host without live references, or nothing at all) and
 * whatever the preview route was sent into one complete settings object, and
 * never throws.
 */
import type {
  AiCommitLanguage,
  AiCommitLimits,
  AiCommitRoute,
  AiCommitScope,
  AiCommitSettings,
} from '../shared/git.ts'
import type { PluginConfig } from './config.ts'

/** Longest values the configuration schema accepts. */
export const AI_COMMIT_LIMITS: AiCommitLimits = {
  provider: 200,
  model: 200,
  instructions: 2_000,
}

/** Settings a plugin without configuration, and every unset field, uses. */
export const AI_COMMIT_DEFAULTS: AiCommitSettings = {
  language: 'auto',
  route: 'session',
  provider: '',
  model: '',
  scope: 'all',
  instructions: '',
}

const LANGUAGES: readonly AiCommitLanguage[] = ['auto', 'zh', 'en']
const ROUTES: readonly AiCommitRoute[] = ['session', 'default', 'custom']
const SCOPES: readonly AiCommitScope[] = ['all', 'staged']

/**
 * Read one enumerated field.
 * @param value - untrusted value.
 * @param allowed - accepted members.
 * @param fallback - member used for anything else.
 * @returns the member `value` names, or `fallback`.
 */
function memberOf<Value extends string>(
  value: unknown,
  allowed: readonly Value[],
  fallback: Value,
): Value {
  return typeof value === 'string' && (allowed as readonly string[]).includes(value)
    ? (value as Value)
    : fallback
}

/**
 * Read one bounded text field: trimmed, and cut to the schema's limit.
 * @param value - untrusted value.
 * @param limit - longest accepted text.
 * @returns the trimmed text, at most `limit` characters.
 */
function textOf(value: unknown, limit: number): string {
  if (typeof value !== 'string') return ''
  const text = value.trim()
  const characters = Array.from(text)
  return characters.length <= limit ? text : characters.slice(0, limit).join('')
}

/**
 * Complete one settings object from untrusted values.
 * @param value - settings-shaped value, or anything else.
 * @returns complete settings; unknown members fall back to their default.
 */
export function normalizeAiCommitSettings(value: unknown): AiCommitSettings {
  if (value === null || typeof value !== 'object') return { ...AI_COMMIT_DEFAULTS }
  const candidate = value as Partial<Record<keyof AiCommitSettings, unknown>>
  return {
    language: memberOf(candidate.language, LANGUAGES, AI_COMMIT_DEFAULTS.language),
    route: memberOf(candidate.route, ROUTES, AI_COMMIT_DEFAULTS.route),
    provider: textOf(candidate.provider, AI_COMMIT_LIMITS.provider),
    model: textOf(candidate.model, AI_COMMIT_LIMITS.model),
    scope: memberOf(candidate.scope, SCOPES, AI_COMMIT_DEFAULTS.scope),
    instructions: textOf(candidate.instructions, AI_COMMIT_LIMITS.instructions),
  }
}

/**
 * Read the settings one generation runs with.
 *
 * The loader passes the resolved configuration to `apply`; a volatile field
 * arrives as a reference whose `get()` returns the current value, so every
 * operation reads the settings that are in effect when it starts.
 * @param config - configuration `apply` received, if any.
 * @returns complete settings.
 */
export function readAiCommitSettings(config: PluginConfig | undefined): AiCommitSettings {
  const section: unknown = config?.aiCommit
  if (section !== null && typeof section === 'object' && 'get' in section) {
    const reference = section as { get(): unknown }
    return typeof reference.get === 'function'
      ? normalizeAiCommitSettings(reference.get())
      : { ...AI_COMMIT_DEFAULTS }
  }
  return normalizeAiCommitSettings(section)
}
