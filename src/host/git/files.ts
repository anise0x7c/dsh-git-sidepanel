/**
 * Direct filesystem access for browser-supplied untracked paths.
 *
 * Git-backed reads and writes deliberately stay in Git. Untracked previews and
 * deletion, plus rewriting a conflict block in a tracked working file, touch
 * the filesystem directly, so all of them walk the parent chain without
 * following links and use a checked descriptor. Deletion unlinks the final
 * entry without following it.
 * Node has no portable `openat`, so a malicious local process that swaps an
 * ancestor directory between the check and the operation is out of scope; the
 * repository and local account are trusted, the browser path is not.
 */
import { constants, type Stats } from 'node:fs'
import { type FileHandle, lstat, open, rmdir, unlink } from 'node:fs/promises'
import { dirname, join, relative, sep } from 'node:path'
import { GitGraphError } from '../errors.ts'
import { clipFailureText, logWarning } from '../output.ts'
import { gitExitCode, gitFailure, runGit } from './exec.ts'
import { resolveRepositoryPath } from './paths.ts'

/** Largest number of untracked bytes a preview reads. */
const MAX_UNTRACKED_BYTES = 512 * 1024

/** Open flag value, tolerating platforms without no-follow or non-blocking. */
const DIRECT_OPEN_FLAGS =
  constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0)

/** Open flag value for rewriting one regular working-tree file in place. */
const DIRECT_WRITE_FLAGS =
  constants.O_RDWR | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0)

/** One direct target: its absolute path and lstat result. */
interface DirectTarget {
  absolute: string
  info: Stats
}

/** Whether an lstat/open failure means the target is simply absent. */
function isMissing(error: unknown): boolean {
  const code = (error as NodeJS.ErrnoException).code
  return code === 'ENOENT' || code === 'ENOTDIR'
}

/**
 * Refuse a path whose parent chain contains a symbolic link.
 * @returns false when a parent is missing or not a directory, so the target
 * cannot exist through it.
 */
export async function hasOrdinaryParents(
  root: string,
  absolute: string,
  label: string,
): Promise<boolean> {
  const parts = relative(root, absolute).split(sep)
  let current = root
  for (const part of parts.slice(0, -1)) {
    current = join(current, part)
    let info: Stats
    try {
      info = await lstat(current)
    } catch (error) {
      if (isMissing(error)) return false
      throw error
    }
    if (info.isSymbolicLink()) {
      throw new GitGraphError(
        'path-outside-repository',
        `"${label}" passes through a symbolic link.`,
        400,
      )
    }
    if (!info.isDirectory()) return false
  }
  return true
}

/**
 * Inspect one direct target without following its final link.
 * @returns the target, or undefined when it does not exist.
 */
async function directTarget(root: string, path: string): Promise<DirectTarget | undefined> {
  const absolute = resolveRepositoryPath(root, path)
  if (!(await hasOrdinaryParents(root, absolute, path))) return undefined
  try {
    return { absolute, info: await lstat(absolute) }
  } catch (error) {
    if (isMissing(error)) return undefined
    throw error
  }
}

/**
 * A preview failure that does not distinguish a missing file, a link or
 * another non-regular type through the wire.
 */
function unreadable(path: string): GitGraphError {
  return new GitGraphError('not-found', `"${path}" is not a readable file.`, 404)
}

/** A direct deletion failure for a target that is not an ordinary file or link. */
function notAFile(path: string): GitGraphError {
  return new GitGraphError('not-a-file', `"${path}" is not a file.`, 409)
}

/** Refuse a path that is absent from Git's non-ignored untracked candidates. */
function notUntracked(path: string): GitGraphError {
  return new GitGraphError('not-untracked', `"${path}" is not an untracked, non-ignored file.`, 409)
}

/**
 * Report whether Git's index considers a path untracked.
 *
 * The browser's `untracked` flag is only a request; these commands are the
 * authority for both preview and deletion. A path present in the index is
 * always tracked. Otherwise `ls-files --others` must list the exact path;
 * ignored paths are intentionally not candidates, matching the status list
 * that never offers them.
 * @param root - repository root.
 * @param path - repository-relative path, already validated.
 * @returns whether the path is an untracked, non-ignored working-tree file.
 */
export async function isUntrackedPath(root: string, path: string): Promise<boolean> {
  const cached = await runGit(root, ['ls-files', '--error-unmatch', '--', path])
  if (cached.ok) return false
  if (gitExitCode(cached) !== 1) throw gitFailure(cached, 'ls-files')
  const others = await runGit(root, [
    'ls-files',
    '--others',
    '--exclude-standard',
    '-z',
    '--',
    path,
  ])
  if (!others.ok) {
    throw gitFailure(others, 'ls-files --others')
  }
  return others.stdout.split('\0').includes(path)
}

/**
 * Read a bounded untracked preview without following a final link.
 * @param root - repository root.
 * @param path - repository-relative path.
 * @returns the read bytes and whether the file was longer than the cap.
 */
export async function readUntrackedPreview(
  root: string,
  path: string,
): Promise<{ contents: Buffer; truncated: boolean }> {
  const target = await directTarget(root, path)
  if (target === undefined || !target.info.isFile()) throw unreadable(path)
  if (!(await isUntrackedPath(root, path))) throw notUntracked(path)
  let descriptor: FileHandle | undefined
  try {
    // No-follow plus the descriptor stat closes the gap between the lstat above
    // and the read even when a final component is replaced with a link.
    descriptor = await open(target.absolute, DIRECT_OPEN_FLAGS)
    const info = await descriptor.stat()
    if (!info.isFile()) throw unreadable(path)
    const wanted = Math.min(info.size, MAX_UNTRACKED_BYTES)
    const buffer = Buffer.alloc(wanted)
    let bytesRead = 0
    while (bytesRead < wanted) {
      const read = await descriptor.read(buffer, bytesRead, wanted - bytesRead, bytesRead)
      if (read.bytesRead === 0) break
      bytesRead += read.bytesRead
    }
    return { contents: buffer.subarray(0, bytesRead), truncated: info.size > bytesRead }
  } catch (error) {
    if (error instanceof GitGraphError) throw error
    throw unreadable(path)
  } finally {
    // A close failure must not replace the read's own failure with its own.
    await descriptor?.close().catch((error: unknown) => {
      logWarning(
        'files',
        `Could not close the untracked preview read: ${clipFailureText(
          error instanceof Error ? error.message : String(error),
        )}`,
      )
    })
  }
}

/**
 * Delete one path Git reports as untracked.
 *
 * A final symbolic link is removed by `unlink` itself, so its target is never
 * read or changed; a symbolic-link parent is refused before that.
 * @param root - repository root.
 * @param path - repository-relative path.
 * @returns whether a target existed.
 */
export async function removeUntrackedPath(root: string, path: string): Promise<boolean> {
  const target = await directTarget(root, path)
  if (target === undefined) return false
  // A bounded status read can collapse an untracked directory into one row.
  // Removing it deletes only the untracked, non-ignored files Git lists below
  // it and prunes the directories they leave empty; ignored files stay put.
  if (target.info.isDirectory()) return removeUntrackedDirectory(root, path)
  if (!target.info.isFile() && !target.info.isSymbolicLink()) throw notAFile(path)
  if (!(await isUntrackedPath(root, path))) throw notUntracked(path)
  await unlink(target.absolute)
  return true
}

/**
 * Open one ordinary working-tree file without following its final link.
 * @param root - repository root.
 * @param path - validated repository-relative path.
 * @param flags - open flags containing the platform's no-follow option.
 * @returns the open descriptor, or undefined for a missing target, link or non-regular entry.
 */
async function openOrdinaryFile(
  root: string,
  path: string,
  flags: number,
): Promise<FileHandle | undefined> {
  const absolute = resolveRepositoryPath(root, path)
  if (!(await hasOrdinaryParents(root, absolute, path))) return undefined
  try {
    if (!(await lstat(absolute)).isFile()) return undefined
    const descriptor = await open(absolute, flags)
    try {
      if (!(await descriptor.stat()).isFile()) {
        await descriptor.close()
        return undefined
      }
    } catch (error) {
      await descriptor.close().catch(() => {})
      throw error
    }
    return descriptor
  } catch (error) {
    if (error instanceof GitGraphError) throw error
    const code = (error as NodeJS.ErrnoException).code
    if (isMissing(error) || code === 'ELOOP') return undefined
    throw error
  }
}

/**
 * Close one descriptor without replacing the operation's own failure.
 * @param descriptor - open descriptor.
 * @param label - short operation description for the warning.
 */
async function closeDirect(descriptor: FileHandle, label: string): Promise<void> {
  await descriptor.close().catch((error: unknown) => {
    logWarning(
      'files',
      `Could not close ${label}: ${clipFailureText(
        error instanceof Error ? error.message : String(error),
      )}`,
    )
  })
}

/**
 * Read one regular working-tree text file without following its final link.
 * @param root - repository root.
 * @param path - validated repository-relative path.
 * @returns the decoded content, or undefined when the target is missing, linked or not a file.
 */
export async function readTrackedTextFile(root: string, path: string): Promise<string | undefined> {
  const descriptor = await openOrdinaryFile(root, path, DIRECT_OPEN_FLAGS)
  if (descriptor === undefined) return undefined
  try {
    return await descriptor.readFile('utf8')
  } catch {
    throw unreadable(path)
  } finally {
    await closeDirect(descriptor, 'a working-tree file read')
  }
}

/**
 * Rewrite one regular working-tree text file through a checked, no-follow
 * descriptor. A missing target, final symbolic link or non-regular entry is
 * refused before the transform runs; a transform failure leaves the file
 * unchanged.
 * @param root - repository root.
 * @param path - validated repository-relative path.
 * @param transform - computes the new content from the current content.
 */
export async function rewriteTrackedTextFile(
  root: string,
  path: string,
  transform: (text: string) => string,
): Promise<void> {
  const descriptor = await openOrdinaryFile(root, path, DIRECT_WRITE_FLAGS)
  if (descriptor === undefined) throw notAFile(path)
  try {
    const original = await descriptor.readFile('utf8')
    const next = transform(original)
    const bytes = Buffer.from(next, 'utf8')
    await descriptor.truncate(0)
    let offset = 0
    while (offset < bytes.length) {
      const { bytesWritten } = await descriptor.write(bytes, offset, bytes.length - offset, offset)
      if (bytesWritten === 0) {
        throw new GitGraphError('not-a-file', `"${path}" could not be written.`, 409)
      }
      offset += bytesWritten
    }
  } finally {
    await closeDirect(descriptor, 'a rewritten working-tree file')
  }
}

/**
 * Whether Git reports no tracked path at or under one directory and at least
 * one untracked, non-ignored file below it.
 * @param root - repository root.
 * @param path - repository-relative directory path.
 * @returns true when the directory is an untracked directory Git collapsed.
 */
async function isUntrackedDirectory(root: string, path: string): Promise<boolean> {
  const cached = await runGit(root, ['ls-files', '--error-unmatch', '--', path])
  if (cached.ok) return false
  if (gitExitCode(cached) !== 1) throw gitFailure(cached, 'ls-files')
  const others = await runGit(root, [
    'ls-files',
    '--others',
    '--exclude-standard',
    '-z',
    '--',
    path,
  ])
  if (!others.ok) throw gitFailure(others, 'ls-files --others')
  return others.stdout.split('\0').some((entry) => entry.startsWith(`${path}/`))
}

/**
 * Delete the untracked files below one collapsed directory and prune the
 * directories they leave empty, without following symbolic links and without
 * touching ignored files that remain there.
 * @param root - repository root.
 * @param path - repository-relative directory path.
 * @returns true when the directory was an untracked directory.
 */
async function removeUntrackedDirectory(root: string, path: string): Promise<boolean> {
  if (!(await isUntrackedDirectory(root, path))) throw notUntracked(path)
  const listing = await runGit(root, [
    'ls-files',
    '--others',
    '--exclude-standard',
    '-z',
    '--',
    path,
  ])
  if (!listing.ok) throw gitFailure(listing, 'ls-files --others')
  const files = listing.stdout.split('\0').filter((entry) => entry !== '')
  if (files.length === 0) throw notUntracked(path)
  const directories = new Set<string>([path])
  for (const file of files) {
    const target = await directTarget(root, file)
    if (target === undefined) continue
    if (!target.info.isFile() && !target.info.isSymbolicLink()) throw notAFile(file)
    await unlink(target.absolute)
    let current = dirname(file)
    while (current !== '' && current !== '.' && current !== path) {
      directories.add(current)
      current = dirname(current)
    }
    directories.add(path)
  }
  const deepestFirst = [...directories].sort((left, right) => right.length - left.length)
  for (const directory of deepestFirst) {
    try {
      const absolute = resolveRepositoryPath(root, directory)
      const info = await lstat(absolute)
      if (!info.isDirectory() || info.isSymbolicLink()) continue
      await rmdir(absolute)
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code
      if (code === 'ENOENT' || code === 'ENOTEMPTY' || code === 'EEXIST' || code === 'ENOTDIR')
        continue
      throw error
    }
  }
  return true
}
