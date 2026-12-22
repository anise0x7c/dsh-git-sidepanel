/**
 * Bounded, credential- and path-safe failure text shared by the Host and
 * browser bundles.
 *
 * This pure runtime module is bundled separately into each side's artifact and
 * must stay free of Node and DOM APIs. The Host passes redaction and clipping
 * options; the browser calls {@link sanitizeFailureText} with the defaults.
 *
 * Remote URLs lose userinfo and credential-like query parameters, absolute
 * filesystem paths become `<path>` (or a repository-relative path when a known
 * repository root contains them), and the result keeps only a few leading
 * lines up to a bounded character count.
 */

/** Longest failure text returned to the browser or recorded in a log. */
export const MAX_FAILURE_TEXT = 500

/** Leading lines kept before an ellipsis marks dropped lines. */
export const MAX_FAILURE_LINES = 4

/** Placeholder for an absolute path outside a known repository. */
export const REDACTED_PATH = '<path>'

/** Placeholder for the repository root itself. */
export const REDACTED_REPOSITORY = '<repository>'

/** Options controlling failure-text redaction and clipping. */
export interface FailureTextOptions {
  /** Known repository root whose paths render repository-relative. */
  readonly root?: string | undefined
  /** Known sensitive absolute paths replaced with `<path>`. */
  readonly sensitivePaths?: readonly string[] | undefined
  /** Longest retained text; defaults to {@link MAX_FAILURE_TEXT}. */
  readonly maxLength?: number | undefined
  /** Leading lines retained; defaults to {@link MAX_FAILURE_LINES}. */
  readonly maxLines?: number | undefined
}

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
 * Replace an absolute path with a relative path when inside `root`.
 * @param value - path token.
 * @param root - known absolute repository root.
 * @returns repository-relative path, `<repository>` for the root itself, or
 *   undefined when the path is outside the root.
 */
function relativeToRoot(value: string, root: string): string | undefined {
  const normalizedValue = value.replaceAll('\\', '/')
  const normalizedRoot = root.replaceAll('\\', '/').replace(/\/+$/, '')
  if (normalizedRoot === '') return undefined
  const ignoreCase = /^[A-Za-z]:/.test(normalizedRoot) || /^[A-Za-z]:/.test(normalizedValue)
  const comparableValue = ignoreCase ? normalizedValue.toLowerCase() : normalizedValue
  const comparableRoot = ignoreCase ? normalizedRoot.toLowerCase() : normalizedRoot
  if (comparableValue === comparableRoot) return ''
  if (!comparableValue.startsWith(`${comparableRoot}/`)) return undefined
  return normalizedValue.slice(normalizedRoot.length + 1)
}

/**
 * Replace one absolute path token, honoring known roots and sensitive paths.
 * @param value - absolute path token.
 * @param options - redaction options.
 * @returns placeholder or repository-relative path.
 */
function redactAbsolutePath(value: string, options: FailureTextOptions): string {
  const root = options.root
  if (root !== undefined && root !== '') {
    const relative = relativeToRoot(value, root)
    if (relative !== undefined) {
      return relative === '' ? REDACTED_REPOSITORY : relative
    }
  }
  return REDACTED_PATH
}

/**
 * Replace known sensitive paths and every absolute path in already-safe text.
 * @param source - text after URL redaction.
 * @param options - redaction options.
 * @returns text without absolute paths.
 */
function redactAbsolutePaths(source: string, options: FailureTextOptions): string {
  let result = source
  const sensitivePaths = [...(options.sensitivePaths ?? [])]
    .filter((value) => value !== '')
    .sort((left, right) => right.length - left.length)
  for (const path of sensitivePaths) {
    result = result.replaceAll(path, REDACTED_PATH)
    const alternate = path.includes('\\') ? path.replaceAll('\\', '/') : path.replaceAll('/', '\\')
    if (alternate !== path) result = result.replaceAll(alternate, REDACTED_PATH)
  }
  result = result.replace(
    QUOTED_ABSOLUTE,
    (_match, quote: string, content: string) =>
      `${quote}${redactAbsolutePath(content, options)}${quote}`,
  )
  result = result.replace(WINDOWS_ABSOLUTE, (match) => redactAbsolutePath(match, options))
  result = result.replace(UNC_ABSOLUTE, (match) => redactAbsolutePath(match, options))
  result = result.replace(POSIX_ABSOLUTE, (match) => redactAbsolutePath(match, options))
  return result
}

/**
 * Remove credentials, query tokens and absolute paths from text without
 * clipping it.
 * @param text - untrusted display text.
 * @param options - redaction options.
 * @returns redacted text.
 */
export function redactSensitiveText(text: string, options: FailureTextOptions = {}): string {
  if (text === '') return ''
  const limit = Math.max(2048, (options.maxLength ?? MAX_FAILURE_TEXT) * 8)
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
  result = redactAbsolutePaths(result, options)
  result = result.replace(STASHED_URL, (_match, index: string) => urls[Number(index)] ?? '')
  return result
}

/**
 * Bound and redact one untrusted failure text for an error envelope or log.
 * @param text - untrusted failure text.
 * @param options - redaction and bound options.
 * @returns safe, bounded display text.
 */
export function sanitizeFailureText(text: string, options: FailureTextOptions = {}): string {
  const maxLength = Math.max(32, options.maxLength ?? MAX_FAILURE_TEXT)
  const maxLines = Math.max(1, options.maxLines ?? MAX_FAILURE_LINES)
  const trimmed = text.replace(/\r\n?/g, '\n').trim()
  if (trimmed === '') return ''
  const redacted = redactSensitiveText(trimmed, { ...options, maxLength })
  const lines = redacted.split('\n')
  let result = lines.slice(0, maxLines).join('\n').trim()
  if (lines.length > maxLines) result = `${result}\n…`
  const characters = Array.from(result)
  if (characters.length > maxLength) {
    result = `${characters.slice(0, maxLength - 1).join('')}…`
  }
  return result
}
