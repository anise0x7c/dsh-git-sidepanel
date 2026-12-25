/**
 * Build the document-preview resource address for a diff's file.
 *
 * The address grammar mirrors `@deepseek-ai/dsh-util-workspace-path` so the
 * browser bundle keeps no runtime import of host packages.
 */

const FILE_ADDRESS_PREFIX = 'dsh-resource://file/session/'

/**
 * Whether a path is absolute in either POSIX or Windows spelling.
 * @param path - candidate path.
 * @returns true for an absolute path.
 */
function isAbsolutePath(path: string): boolean {
  return path.startsWith('/') || /^[A-Za-z]:[/\\]/.test(path) || path.startsWith('\\\\')
}

/**
 * Join a repository-relative path under a repository root.
 * @param root - absolute repository root, when known.
 * @param path - absolute or repository-relative path.
 * @returns the absolute path when possible, otherwise the original path.
 */
function resolveFilePath(root: string | undefined, path: string): string {
  if (isAbsolutePath(path)) return path
  if (root === undefined || root === '') return path
  const separator = /^[A-Za-z]:[/\\]/.test(root) && root.includes('\\') ? '\\' : '/'
  const base = root.replace(/[/\\]+$/, '')
  const relative = path.replace(/^(?:\.?[/\\])+/, '')
  return `${base}${separator}${relative}`
}

/**
 * Component-encode one address segment, keeping a drive colon literal.
 * @param segment - decoded segment.
 * @returns the encoded segment.
 */
function encodeSegment(segment: string): string {
  return encodeURIComponent(segment).replace(/%3A/gi, ':')
}

/**
 * Encode a slash-separated path segment by segment.
 * @param path - normalized slash-separated path.
 * @returns the encoded path.
 */
function encodePath(path: string): string {
  return path.split('/').map(encodeSegment).join('/')
}

/**
 * Address one diff file for the host's file preview.
 * @param sessionId - Session the diff tab belongs to.
 * @param root - absolute repository root, when known.
 * @param path - diff path, absolute or repository-relative.
 * @returns the `dsh-resource://file/session/...` address.
 */
export function diffFileAddress(sessionId: string, root: string | undefined, path: string): string {
  const normalized = resolveFilePath(root, path)
    .replace(/\\/g, '/')
    .replace(/^(?:\.\/)+/, '')
  return `${FILE_ADDRESS_PREFIX}${encodeSegment(sessionId)}/${encodePath(normalized)}`
}
