/**
 * Client-side mirror of the Host's bounded failure-text rules.
 *
 * Unmapped Host failure messages are shown in notices and panes, so the
 * browser defensively removes URL credentials, sensitive query parameters and
 * absolute filesystem paths, then bounds the displayed text. Mapped codes keep
 * their localized copy in `errorText`.
 */

/** Longest failure text shown to the user. */
export const MAX_FAILURE_TEXT = 500

/** Leading lines kept before an ellipsis marks dropped lines. */
export const MAX_FAILURE_LINES = 4

/** Placeholder for an absolute path. */
export const REDACTED_PATH = '<path>'

const SENSITIVE_QUERY_KEY =
  /(?:token|secret|passw|pwd|auth|credential|signature|api[_-]?key|access[_-]?key|private[_-]?key|bearer|session|oauth)|(?:^|[^a-z0-9])(?:key|sig)(?:[^a-z0-9]|$)/i
const URL_TOKEN = /[A-Za-z][A-Za-z0-9+.-]*:\/\/[^\s'"`<>()[\]{},;]+/g
const SCP_TOKEN =
  /(?<![A-Za-z0-9_.@-])([A-Za-z0-9._-]+(?::[^\s@'"`<>()[\]{},;]*)?)@([A-Za-z0-9.-]+):([^\s'"`<>()[\]{},;]+)/g
const QUOTED_ABSOLUTE = /(['"`])((?:\/(?!\/)|[A-Za-z]:[\\/]|\\\\)[^'"`\r\n]*)\1/g
const WINDOWS_ABSOLUTE = /(?<![A-Za-z0-9_])([A-Za-z]:[\\/][^\s'"`<>|?*,;)]*)/g
const UNC_ABSOLUTE = /(\\\\[^\\/\s'"`<>|?*,;]+\\[^\s'"`<>|?*,;]+(?:\\(?:[^\s'"`<>|?*,;)]*))*)/g
const POSIX_ABSOLUTE = /(?<![A-Za-z0-9_./-])\/(?!\/)[^\s'"`<>()[\]{}|,;]+/g
const STASHED_URL = /\uE000U(\d+)\uE000/g

/**
 * Whether a query parameter name looks credential-bearing.
 * @param raw - raw parameter name before `=`.
 * @returns true when the parameter must be removed.
 */
function isSensitiveQueryKey(raw: string): boolean {
  let key = raw
  try {
    key = decodeURIComponent(raw)
  } catch {
    // Keep the raw key; it is checked as written.
  }
  return SENSITIVE_QUERY_KEY.test(key)
}

/**
 * Remove credential-like query parameters from one URL-like value.
 * @param value - URL or URL-like path including optional query and fragment.
 * @returns value without credential-like query parameters.
 */
function stripSensitiveQuery(value: string): string {
  const hashIndex = value.indexOf('#')
  const hash = hashIndex === -1 ? '' : value.slice(hashIndex)
  const beforeHash = hashIndex === -1 ? value : value.slice(0, hashIndex)
  const queryIndex = beforeHash.indexOf('?')
  if (queryIndex === -1) return value
  const base = beforeHash.slice(0, queryIndex)
  const query = beforeHash.slice(queryIndex + 1)
  if (query === '') return value
  const kept = query.split('&').filter((pair) => {
    if (pair === '') return false
    const equals = pair.indexOf('=')
    const key = equals === -1 ? pair : pair.slice(0, equals)
    return !isSensitiveQueryKey(key)
  })
  return kept.length === 0 ? `${base}${hash}` : `${base}?${kept.join('&')}${hash}`
}

/**
 * Redact userinfo and credential-like query parameters from a URL token.
 * @param value - standalone URL or scp-like remote value.
 * @returns redacted value.
 */
function redactUrlValue(value: string): string {
  let result = value
  result = result.replace(/^([A-Za-z][A-Za-z0-9+.-]*:\/\/)([^/?#\s@]+)@/, '$1***@')
  result = result.replace(/^(\/\/)([^/?#\s@]+)@/, '$1***@')
  result = result.replace(/^([^/?#\s@:]+(?::[^/?#\s@]*)?)@(?=[^/?#\s@]+:)/, '***@')
  return stripSensitiveQuery(result)
}

/**
 * Redact one URL token found in free text, hiding local file paths.
 * @param token - URL including scheme.
 * @returns safe URL text.
 */
function redactTextUrl(token: string): string {
  const redacted = redactUrlValue(token)
  if (/^file:\/\//i.test(redacted)) return 'file://<path>'
  return redacted
}

/**
 * Replace one absolute path token with a placeholder.
 * @returns placeholder.
 */
function redactAbsolutePath(): string {
  return REDACTED_PATH
}

/**
 * Remove credentials, query tokens and absolute paths from text.
 * @param text - untrusted display text.
 * @param maxLength - target length used to bound preprocessing.
 * @returns redacted text.
 */
function redactSensitiveText(text: string, maxLength: number): string {
  if (text === '') return ''
  const limit = Math.max(2048, maxLength * 8)
  let source = text.replace(/\r\n?/g, '\n')
  if (source.length > limit) {
    const head = source.slice(0, limit)
    const newline = head.lastIndexOf('\n')
    if (newline > 0) source = head.slice(0, newline)
    else {
      const whitespace = head.search(/\s\S*$/)
      source = whitespace > 0 && whitespace > limit - 512 ? head.slice(0, whitespace) : head
      const scheme = source.lastIndexOf('://')
      if (scheme !== -1 && /[A-Za-z][A-Za-z0-9+.-]*$/.test(source.slice(0, scheme))) {
        source = source.slice(0, source.lastIndexOf(' ', scheme) + 1)
      }
    }
  }
  const urls: string[] = []
  let result = source.replace(URL_TOKEN, (match) => {
    urls.push(redactTextUrl(match))
    return `\uE000U${urls.length - 1}\uE000`
  })
  result = result.replace(SCP_TOKEN, (_match, _user: string, host: string, path: string) => {
    return `***@${host}:${stripSensitiveQuery(path)}`
  })
  result = result.replace(
    QUOTED_ABSOLUTE,
    (_match, quote: string) => `${quote}${redactAbsolutePath()}${quote}`,
  )
  result = result.replace(WINDOWS_ABSOLUTE, () => redactAbsolutePath())
  result = result.replace(UNC_ABSOLUTE, () => redactAbsolutePath())
  result = result.replace(POSIX_ABSOLUTE, () => redactAbsolutePath())
  return result.replace(STASHED_URL, (_match, index: string) => urls[Number(index)] ?? '')
}

/**
 * Bound and redact one untrusted failure text for display.
 * @param text - untrusted failure text.
 * @returns safe, bounded display text.
 */
export function sanitizeFailureText(text: string): string {
  const trimmed = text.replace(/\r\n?/g, '\n').trim()
  if (trimmed === '') return ''
  const redacted = redactSensitiveText(trimmed, MAX_FAILURE_TEXT)
  const lines = redacted.split('\n')
  let result = lines.slice(0, MAX_FAILURE_LINES).join('\n').trim()
  if (lines.length > MAX_FAILURE_LINES) result = `${result}\n…`
  const characters = Array.from(result)
  if (characters.length > MAX_FAILURE_TEXT) {
    result = `${characters.slice(0, MAX_FAILURE_TEXT - 1).join('')}…`
  }
  return result
}
