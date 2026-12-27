/**
 * Wire-input validation shared by the RPC dispatcher.
 *
 * Every helper turns an untrusted payload field into a typed value or a stable
 * `bad-request`/domain failure. Repository-relative paths are validated in
 * `git/paths.ts` because Git needs their raw spelling.
 */

import { lstatSync, realpathSync, type Stats } from 'node:fs'
import { isAbsolute, join, relative, resolve, sep } from 'node:path'
import type {
  ConflictBlockChoice,
  ConflictBlockTarget,
  ConflictResolution,
  DiscardSide,
  InitObjectFormat,
  OutputChannel,
} from '../shared/git.ts'
import { GitGraphError } from './errors.ts'
import { gitExitCode, gitFailure, runGit } from './git/exec.ts'
import { isOutsideRoot } from './git/paths.ts'

// A full object id is lowercase hex: 40 characters under SHA-1 and 64 under
// SHA-256 (`extensions.objectFormat = sha256`).
const FULL_OID = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/
// Panel ids carry the client's readable prefix and cryptographic token; the
// shape is bounded so a malformed or oversized value never reaches the watch
// registry.
const PANEL_ID = /^git-panel-[A-Za-z0-9._:-]{1,70}$/
// Session ids are opaque Host identities. Every Session-addressed request
// validates this bounded spelling before resolving a directory or matching a
// subscription, so malformed or oversized values never reach Host services.
const SESSION_ID = /^[A-Za-z0-9._:@-]{1,200}$/
const STASH_REF = /^stash@\{\d+\}$/

/**
 * Whether a remote name carries whitespace or a control character.
 * @param value - candidate remote name.
 * @returns true when a forbidden character is present.
 */
function hasForbiddenCharacter(value: string): boolean {
  for (const character of value) {
    const code = character.codePointAt(0) ?? 0
    if (code < 0x20 || code === 0x7f || /\s/.test(character)) return true
  }
  return false
}

/**
 * Whether a value carries a NUL or other control character.
 * @param value - candidate text.
 * @returns true when a control character is present.
 */
function hasControlCharacter(value: string): boolean {
  for (const character of value) {
    const code = character.codePointAt(0) ?? 0
    if (code < 0x20 || code === 0x7f) return true
  }
  return false
}

/**
 * Read a full commit identity from a mutation request.
 * @param value - untrusted wire value.
 * @returns full commit identifier.
 */
export function commitOf(value: unknown): string {
  if (typeof value !== 'string' || !FULL_OID.test(value)) {
    throw new GitGraphError('bad-request', 'A full commit identifier is required.', 400)
  }
  return value
}

/**
 * Read the non-negative history page offset.
 * @param value - untrusted wire value.
 * @returns the offset, defaulting to zero.
 */
export function historyOffsetOf(value: unknown): number {
  if (value === undefined) return 0
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) {
    throw new GitGraphError(
      'bad-request',
      'The history offset must be a non-negative integer.',
      400,
    )
  }
  return value
}

/**
 * Read the non-negative output-channel cursor.
 * @param value - untrusted wire value.
 * @returns the cursor, defaulting to zero.
 */
export function outputSinceOf(value: unknown): number {
  if (value === undefined) return 0
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) {
    throw new GitGraphError('bad-request', 'The output cursor must be a non-negative integer.', 400)
  }
  return value
}

/**
 * Read the output channel a request selects.
 * @param value - untrusted wire value.
 * @returns the channel, defaulting to the Git channel.
 */
export function outputChannelOf(value: unknown): OutputChannel {
  if (value === undefined) return 'git'
  if (value === 'git' || value === 'commit' || value === 'plugin') return value
  throw new GitGraphError(
    'bad-request',
    'The output channel must be "git", "commit" or "plugin".',
    400,
  )
}

/**
 * Read the side of a change a discard request acts on.
 * @param value - untrusted wire value.
 * @returns `worktree` for unstaged changes or `index` for staged changes.
 */
export function discardSideOf(value: unknown): DiscardSide {
  if (value === 'worktree' || value === 'index') return value
  throw new GitGraphError('bad-request', 'The discard side must be "worktree" or "index".', 400)
}

/**
 * Read how one conflict path should be resolved.
 * @param value - untrusted wire value.
 * @returns `ours`, `theirs`, or `worktree` for the current working copy.
 */
export function conflictResolutionOf(value: unknown): ConflictResolution {
  if (value === 'ours' || value === 'theirs' || value === 'worktree') return value
  throw new GitGraphError(
    'bad-request',
    'The conflict resolution must be "ours", "theirs" or "worktree".',
    400,
  )
}

/**
 * Read which side of one conflict block a resolution keeps.
 * @param value - untrusted wire value.
 * @returns `ours`, `theirs`, or `both`.
 */
export function conflictBlockChoiceOf(value: unknown): ConflictBlockChoice {
  if (value === 'ours' || value === 'theirs' || value === 'both') return value
  throw new GitGraphError(
    'bad-request',
    'The conflict block choice must be "ours", "theirs" or "both".',
    400,
  )
}

/**
 * Read the non-negative conflict block index.
 * @param value - untrusted wire value.
 * @returns zero-based block index.
 */
function conflictBlockIndexOf(value: unknown): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) {
    throw new GitGraphError(
      'bad-request',
      'The conflict block index must be a non-negative integer.',
      400,
    )
  }
  return value
}

/**
 * Read the one-based opening marker line of a conflict block.
 * @param value - untrusted wire value.
 * @returns one-based line number.
 */
function conflictBlockLineOf(value: unknown): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 1) {
    throw new GitGraphError(
      'bad-request',
      'The conflict block start line must be a positive integer.',
      400,
    )
  }
  return value
}

/**
 * Read the opening marker line the browser saw.
 * @param value - untrusted wire value.
 * @returns the marker line without its line ending.
 */
function conflictBlockMarkerOf(value: unknown): string {
  if (
    typeof value !== 'string' ||
    value.length === 0 ||
    value.length > 1000 ||
    /[\0\r\n]/.test(value)
  ) {
    throw new GitGraphError('bad-request', 'The conflict marker line is not valid text.', 400)
  }
  return value
}

/**
 * Read one conflict block resolution target from its wire fields.
 * @param payload - validated request fields.
 * @returns the typed block target.
 */
export function conflictBlockTargetOf(payload: Record<string, unknown>): ConflictBlockTarget {
  return {
    index: conflictBlockIndexOf(payload.index),
    startLine: conflictBlockLineOf(payload.startLine),
    marker: conflictBlockMarkerOf(payload.marker),
    choice: conflictBlockChoiceOf(payload.choice),
  }
}

/**
 * Validate a commit message.
 * @param value - untrusted wire value.
 * @returns the trimmed, non-empty message.
 */
export function commitMessageOf(value: unknown): string {
  const message = typeof value === 'string' ? value.trim() : ''
  if (message === '') throw new GitGraphError('empty-message', 'A commit message is required.', 400)
  if (message.length > 20_000)
    throw new GitGraphError('message-too-long', 'The commit message is too long.', 400)
  return message
}

/**
 * Validate an optional tag message.
 * @param value - untrusted wire value.
 * @returns the trimmed message, empty for a lightweight tag.
 */
export function tagMessageOf(value: unknown): string {
  if (value !== undefined && (typeof value !== 'string' || value.length > 20_000)) {
    throw new GitGraphError('bad-request', 'A tag message is too long or not text.', 400)
  }
  return typeof value === 'string' ? value.trim() : ''
}

/**
 * Validate a tag or commit reference before it becomes a Git argument.
 *
 * The value stays in its original spelling, so a branch, tag or abbreviated
 * commit id can all be named. It must be plain text that cannot be mistaken for
 * an option, and Git must be able to resolve it to a commit.
 * @param root - resolved repository root.
 * @param value - untrusted wire value.
 * @returns the original reference spelling.
 */
export async function refOf(root: string, value: unknown): Promise<string> {
  if (
    typeof value !== 'string' ||
    value.length === 0 ||
    value.length > 300 ||
    value.startsWith('-') ||
    hasForbiddenCharacter(value)
  ) {
    throw new GitGraphError('bad-request', 'A valid ref or commit is required.', 400)
  }
  const resolved = await runGit(root, [
    'rev-parse',
    '--verify',
    '--quiet',
    '--end-of-options',
    `${value}^{commit}`,
  ])
  if (resolved.ok) return value
  if (gitExitCode(resolved) === undefined) throw gitFailure(resolved, 'rev-parse')
  throw new GitGraphError('unknown-ref', `"${value}" does not name a commit.`, 404)
}

/**
 * Validate one stash reflog selector.
 * @param value - untrusted wire value.
 * @returns the selector such as `stash@{1}`.
 */
export function stashRefOf(value: unknown): string {
  if (typeof value !== 'string' || !STASH_REF.test(value)) {
    throw new GitGraphError('bad-request', 'A stash entry such as stash@{0} is required.', 400)
  }
  return value
}

/**
 * Resolve a clone destination inside the Session working directory.
 *
 * The value must be relative, must not leave the Session directory and must not
 * be the directory itself; whether it already exists is checked when cloning.
 * @param cwd - absolute Session working directory.
 * @param value - untrusted wire value.
 * @returns absolute destination inside `cwd`.
 */
export function cloneTargetOf(cwd: string, value: unknown): string {
  if (
    typeof value !== 'string' ||
    value === '' ||
    value === '.' ||
    value.includes('\0') ||
    isAbsolute(value)
  ) {
    throw new GitGraphError('bad-request', 'A relative clone destination is required.', 400)
  }
  const target = resolve(cwd, value)
  if (isOutsideRoot(cwd, target)) {
    throw new GitGraphError(
      'path-outside-repository',
      `"${value}" is outside the working directory.`,
      400,
    )
  }
  assertAbsentOfSymlinks(cwd, target, value)
  return target
}

/** Whether a filesystem lookup means a component is simply absent. */
function isMissing(error: unknown): boolean {
  const code = (error as NodeJS.ErrnoException).code
  return code === 'ENOENT' || code === 'ENOTDIR'
}

/**
 * Verify that no existing component of a clone target is a symbolic link and
 * that its deepest existing ancestor resolves inside the real Session root.
 * @param cwd - absolute Session working directory.
 * @param target - lexically resolved destination inside `cwd`.
 * @param value - original wire path for failure messages.
 */
function assertAbsentOfSymlinks(cwd: string, target: string, value: string): void {
  let realRoot = cwd
  try {
    realRoot = realpathSync(cwd)
  } catch (error) {
    if (!isMissing(error)) throw error
    throw new GitGraphError(
      'path-outside-repository',
      `"${value}" is outside the working directory.`,
      400,
    )
  }
  let current = cwd
  let deepestExisting = cwd
  for (const part of relative(cwd, target).split(sep)) {
    current = join(current, part)
    let info: Stats
    try {
      info = lstatSync(current)
    } catch (error) {
      if (isMissing(error)) break
      throw error
    }
    if (info.isSymbolicLink()) {
      throw new GitGraphError(
        'path-outside-repository',
        `"${value}" passes through a symbolic link.`,
        400,
      )
    }
    deepestExisting = current
  }
  if (deepestExisting === cwd) return
  let realExisting = deepestExisting
  try {
    realExisting = realpathSync(deepestExisting)
  } catch (error) {
    if (!isMissing(error)) throw error
    throw new GitGraphError(
      'path-outside-repository',
      `"${value}" is outside the working directory.`,
      400,
    )
  }
  if (isOutsideRoot(realRoot, realExisting)) {
    throw new GitGraphError(
      'path-outside-repository',
      `"${value}" is outside the working directory.`,
      400,
    )
  }
}

/**
 * Validate the object hash algorithm of an `init` request.
 * @param value - untrusted wire value.
 * @returns the object format id, defaulting to `sha1`.
 */
export function initObjectFormatOf(value: unknown): InitObjectFormat {
  if (value === undefined) return 'sha1'
  if (value === 'sha1' || value === 'sha256') return value
  throw new GitGraphError('bad-request', 'The object format must be "sha1" or "sha256".', 400)
}

/**
 * Validate the initial branch name of an `init` request.
 * @param cwd - Session working directory, even before a repository exists.
 * @param value - untrusted branch name.
 * @returns the validated branch name.
 */
export async function initBranchNameOf(cwd: string, value: unknown): Promise<string> {
  if (typeof value !== 'string' || value.length === 0) {
    throw new GitGraphError('bad-request', 'An initial branch name is required.', 400)
  }
  if (value.length > 200 || value.startsWith('-')) {
    throw new GitGraphError('bad-request', `"${value}" is not a valid branch name.`, 400)
  }
  const formatted = await runGit(cwd, ['check-ref-format', '--branch', value])
  if (!formatted.ok) {
    if (gitExitCode(formatted) === undefined) throw gitFailure(formatted, 'check-ref-format')
    throw new GitGraphError('bad-request', `"${value}" is not a valid branch name.`, 400)
  }
  return value
}

/**
 * Read the panel identity of a `watch` request.
 * @param payload - request.
 * @returns the validated panel identity.
 */
export function panelOf(payload: Record<string, unknown>): string {
  const panel = payload.panel
  if (typeof panel !== 'string' || !PANEL_ID.test(panel)) {
    throw new GitGraphError('bad-request', 'A panel identity is required.', 400)
  }
  return panel
}

/**
 * Validate the Session identity naming the target Session.
 * @param value - untrusted wire value.
 * @returns the validated Session identity.
 */
export function sessionIdOf(value: unknown): string {
  if (typeof value !== 'string' || !SESSION_ID.test(value)) {
    throw new GitGraphError('bad-request', 'A Session identity is required.', 400)
  }
  return value
}

/**
 * Largest repository identity a request may carry.
 *
 * An identity is authenticated ciphertext (nonce, plaintext and tag) encoded
 * as unpadded base64url, so its length grows with the canonical root: 8,192
 * characters decode to 6,144 bytes, which after the 28-byte AEAD overhead,
 * 4-byte Session-length prefix and 200-character Session identity leaves
 * 5,912 bytes for the root. That covers a 4,096-byte POSIX canonical path
 * with margin and longer Windows paths, without paying the body-size cost of
 * 32K extended-length Windows paths for repositories discovery rarely sees.
 */
export const MAX_REPO_ID_LENGTH = 8192

/**
 * Largest repository identity batch one request may carry.
 *
 * Discovery answers at most 50 repositories per Session, so 64 covers one
 * complete listing with headroom. Sixty-four maximal 8,192-character
 * identities stay under the 1 MiB request body bound in `http/respond.ts`; a
 * larger batch would require a multi-megabyte body limit for no real listing.
 */
export const MAX_REPOSITORY_IDS = 64

/**
 * Read the required repository identity of a repository operation.
 * @param value - untrusted wire value.
 * @returns the non-empty identity string.
 */
export function repoIdOf(value: unknown): string {
  if (
    typeof value !== 'string' ||
    value === '' ||
    value.length > MAX_REPO_ID_LENGTH ||
    value.includes('\0')
  ) {
    throw new GitGraphError('bad-request', 'A repository identity is required.', 400)
  }
  return value
}

/**
 * Validate one batch of repository identities.
 * @param value - untrusted wire value.
 * @returns unique repository identities in request order.
 */
export function repositoryIdsOf(value: unknown): string[] {
  if (!Array.isArray(value) || value.length > MAX_REPOSITORY_IDS) {
    throw new GitGraphError(
      'bad-request',
      `A repository identity list of at most ${MAX_REPOSITORY_IDS} entries is required.`,
      400,
    )
  }
  const ids: string[] = []
  const seen = new Set<string>()
  for (const item of value) {
    const id = repoIdOf(item)
    if (seen.has(id)) continue
    seen.add(id)
    ids.push(id)
  }
  return ids
}

/**
 * Validate a branch name for creation or deletion.
 * @param root - resolved repository root.
 * @param value - untrusted name.
 * @returns the validated name.
 */
export async function branchNameOf(root: string, value: unknown): Promise<string> {
  if (
    typeof value !== 'string' ||
    value.length === 0 ||
    value.length > 200 ||
    value.startsWith('-')
  )
    throw new GitGraphError('bad-request', 'A local branch name is required.', 400)
  const formatted = await runGit(root, ['check-ref-format', '--branch', value])
  if (!formatted.ok) {
    if (gitExitCode(formatted) === undefined) throw gitFailure(formatted, 'check-ref-format')
    throw new GitGraphError('bad-request', `"${value}" is not a valid branch name.`, 400)
  }
  return value
}

/**
 * Validate a branch name for checkout, which reports an unknown branch for an
 * unformattable name as it always has.
 * @param root - resolved repository root.
 * @param value - untrusted name.
 * @returns the validated name.
 */
export async function checkoutBranchNameOf(root: string, value: unknown): Promise<string> {
  if (typeof value !== 'string' || value === '' || value.startsWith('-')) {
    throw new GitGraphError('bad-request', 'A local branch name is required.', 400)
  }
  const formatted = await runGit(root, ['check-ref-format', '--branch', value])
  if (!formatted.ok) {
    if (gitExitCode(formatted) === undefined) throw gitFailure(formatted, 'check-ref-format')
    throw new GitGraphError('unknown-branch', `No local branch named "${value}" exists.`, 404)
  }
  return value
}

/**
 * Validate a tag name and keep it distinguishable from option arguments.
 * @param root - resolved repository root.
 * @param value - untrusted name.
 * @returns the valid tag name.
 */
export async function tagNameOf(root: string, value: unknown): Promise<string> {
  if (
    typeof value !== 'string' ||
    value.length === 0 ||
    value.length > 200 ||
    value.startsWith('-')
  )
    throw new GitGraphError('bad-request', 'A tag name is required.', 400)
  const formatted = await runGit(root, ['check-ref-format', `refs/tags/${value}`])
  if (!formatted.ok) {
    if (gitExitCode(formatted) === undefined) throw gitFailure(formatted, 'check-ref-format')
    throw new GitGraphError('bad-request', `"${value}" is not a valid tag name.`, 400)
  }
  return value
}

/**
 * Validate a configured remote name before it becomes a Git argument.
 *
 * Git still validates the final name; this only rejects option-shaped,
 * whitespace-bearing and obviously malformed values early.
 * @param value - untrusted wire value.
 * @returns the validated remote name.
 */
export function remoteNameOf(value: unknown): string {
  if (
    typeof value !== 'string' ||
    value.length === 0 ||
    value.length > 200 ||
    value.startsWith('-') ||
    hasForbiddenCharacter(value) ||
    /[~^:?*[\\]/.test(value) ||
    value.includes('..') ||
    value.includes('@{') ||
    value.endsWith('/') ||
    value.endsWith('.') ||
    value.endsWith('.lock')
  ) {
    throw new GitGraphError('bad-request', 'A valid remote name is required.', 400)
  }
  return value
}

/**
 * Validate an optional remote name.
 * @param value - untrusted wire value.
 * @returns undefined when absent, otherwise the validated remote name.
 */
export function optionalRemoteNameOf(value: unknown): string | undefined {
  return value === undefined ? undefined : remoteNameOf(value)
}

/**
 * Validate a remote URL before it becomes a Git argument.
 *
 * The scheme stays unrestricted: any transport Git accepts is allowed. The URL
 * is otherwise only fenced against option-shaped input and control characters.
 * @param value - untrusted wire value.
 * @returns the validated remote URL.
 */
export function remoteUrlOf(value: unknown): string {
  if (
    typeof value !== 'string' ||
    value.length === 0 ||
    value.length > 4096 ||
    value.startsWith('-') ||
    hasControlCharacter(value)
  ) {
    throw new GitGraphError('bad-request', 'A valid remote URL is required.', 400)
  }
  return value
}

/**
 * Validate a branch name inside one configured remote.
 *
 * The remote name is validated by the caller; this rejects option-shaped and
 * control-bearing values, the symbolic `HEAD` pointer, and anything Git would
 * not accept as `refs/remotes/<remote>/<value>`.
 * @param root - resolved repository root.
 * @param remote - validated remote name.
 * @param value - untrusted branch name.
 * @returns the validated branch name.
 */
export async function remoteBranchNameOf(
  root: string,
  remote: string,
  value: unknown,
): Promise<string> {
  if (
    typeof value !== 'string' ||
    value === '' ||
    value.startsWith('-') ||
    value === 'HEAD' ||
    hasControlCharacter(value)
  ) {
    throw new GitGraphError('bad-request', 'A valid remote branch name is required.', 400)
  }
  const formatted = await runGit(root, ['check-ref-format', `refs/remotes/${remote}/${value}`])
  if (!formatted.ok) {
    if (gitExitCode(formatted) === undefined) throw gitFailure(formatted, 'check-ref-format')
    throw new GitGraphError('bad-request', `"${value}" is not a valid remote branch name.`, 400)
  }
  return value
}

/**
 * Read a required file path string.
 * @param value - untrusted wire value.
 * @returns the raw path string.
 */
export function filePathOf(value: unknown): string {
  if (typeof value !== 'string') {
    throw new GitGraphError('bad-request', 'A file path is required.', 400)
  }
  return value
}

/**
 * Read an optional rename-source path string.
 * @param value - untrusted wire value.
 * @returns the raw path string, or undefined when absent.
 */
export function optionalFilePathOf(value: unknown): string | undefined {
  if (value === undefined) return undefined
  if (typeof value !== 'string' || value === '') {
    throw new GitGraphError('bad-request', 'A file path is required.', 400)
  }
  return value
}
