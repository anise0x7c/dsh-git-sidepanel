/**
 * Asynchronous repository discovery for one Session directory.
 *
 * Discovery only reads the filesystem: it never runs Git. It reports the
 * repository containing the Session directory, which may sit above it, plus
 * work trees below it up to a fixed depth. Symbolic links are never followed,
 * hidden directories, `.git` and `node_modules` are pruned, and results are
 * deduplicated by canonical root and sorted by their relative path.
 */
import type { Dirent } from 'node:fs'
import { lstat, readdir, readFile, realpath } from 'node:fs/promises'
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import type { RepositoryKind, RepositoryScope } from '../shared/git.ts'

/** Largest number of repositories one discovery answer carries. */
export const MAX_REPOSITORIES = 50
/** Largest number of directories one discovery scan visits. */
export const MAX_DIRECTORIES = 5000
/** Deepest descendant level below the Session directory that is scanned. */
export const MAX_DESCENDANT_DEPTH = 4

/** Repository root found by discovery, before an identity is assigned. */
export interface DiscoveredRepository {
  /** Absolute canonical repository root. */
  readonly root: string
  /** Root relative to the Session directory with `/` separators. */
  readonly relativePath: string
  /** Whether the repository contains the Session directory. */
  readonly containsSession: boolean
  /** Whether this is an ordinary repository, a submodule or a linked worktree. */
  readonly kind: RepositoryKind
}

/** Result of one discovery scan, before identities are assigned. */
export interface DiscoveryResult {
  /** Discovered repositories in relative-path order. */
  readonly repositories: DiscoveredRepository[]
  /** Whether a fixed limit stopped the scan with results left behind. */
  readonly truncated: boolean
}

/**
 * Classify one directory's Git metadata. A `.git` directory is an ordinary
 * repository, a `.git` file whose target carries `commondir` is a linked
 * worktree, and other `.git` files under a `modules` segment are submodules.
 * Symbolic links are not followed.
 * @param directory - absolute directory to inspect.
 * @returns the repository kind, or null when the directory has no valid `.git` marker.
 */
async function repositoryKindOf(directory: string): Promise<RepositoryKind | null> {
  const dotGit = join(directory, '.git')
  try {
    const entry = await lstat(dotGit)
    if (entry.isDirectory()) return 'repository'
    if (!entry.isFile()) return null
  } catch {
    return null
  }
  let text: string
  try {
    text = await readFile(dotGit, 'utf8')
  } catch {
    return null
  }
  const match = /^gitdir:\s*(.+?)\s*$/m.exec(text)
  if (match?.[1] === undefined) return 'repository'
  const gitDir = resolve(directory, match[1])
  try {
    const commonDir = await lstat(join(gitDir, 'commondir'))
    if (commonDir.isFile()) return 'worktree'
  } catch {
    // A submodule gitdir has no commondir file; fall through to its path check.
  }
  return gitDir.split(sep).includes('modules') ? 'submodule' : 'repository'
}

/**
 * Whether a directory carries Git metadata, as a directory or a file (a
 * submodule or linked worktree). Symbolic links are not followed.
 * @param directory - absolute directory to inspect.
 * @returns true when `.git` is a directory or a regular file.
 */
export async function isRepositoryRoot(directory: string): Promise<boolean> {
  return (await repositoryKindOf(directory)) !== null
}

/**
 * Canonicalize one existing directory without following a link inside it.
 * @param directory - absolute directory.
 * @returns canonical absolute path, or null when it cannot be resolved.
 */
async function canonicalDirectory(directory: string): Promise<string | null> {
  try {
    return await realpath(resolve(directory))
  } catch {
    return null
  }
}

/**
 * Render a path relative to the Session directory with `/` separators.
 * @param sessionDirectory - canonical Session directory.
 * @param root - canonical repository root.
 * @returns relative path; empty when both name the same directory.
 */
function relativePathOf(sessionDirectory: string, root: string): string {
  return relative(sessionDirectory, root).split(sep).join('/')
}

/**
 * Find the repository containing one directory, starting at it and walking up.
 * @param directory - canonical directory.
 * @returns canonical repository root and kind, or null when none contains it.
 */
async function containingRepository(
  directory: string,
): Promise<{ root: string; kind: RepositoryKind } | null> {
  let current = directory
  for (;;) {
    const kind = await repositoryKindOf(current)
    if (kind !== null) return { root: current, kind }
    const parent = dirname(current)
    if (parent === current) return null
    current = parent
  }
}

/**
 * Read one directory's subdirectories without following symbolic links.
 * @param directory - canonical directory to read.
 * @returns visible, non-symlink subdirectory entries in name order.
 */
async function childDirectories(directory: string): Promise<Dirent[]> {
  try {
    const entries = await readdir(directory, { withFileTypes: true })
    return entries
      .filter(
        (entry) =>
          entry.isDirectory() &&
          !entry.name.startsWith('.') &&
          entry.name !== 'node_modules' &&
          entry.name !== '.git',
      )
      .sort((left, right) => (left.name < right.name ? -1 : left.name > right.name ? 1 : 0))
  } catch {
    return []
  }
}

/**
 * Discover repositories for one Session directory.
 * @param sessionDirectory - absolute Session working directory.
 * @param scope - `current` only the containing repository, `descendants` also work trees below.
 * @returns discovered repositories and whether a limit truncated the result.
 */
export async function discoverRepositories(
  sessionDirectory: string,
  scope: RepositoryScope,
): Promise<DiscoveryResult> {
  const sessionReal = await canonicalDirectory(sessionDirectory)
  if (sessionReal === null) return { repositories: [], truncated: false }

  const repositories: DiscoveredRepository[] = []
  const seen = new Set<string>()
  const containing = await containingRepository(sessionReal)
  if (containing !== null) {
    seen.add(containing.root)
    repositories.push({
      root: containing.root,
      relativePath: relativePathOf(sessionReal, containing.root),
      containsSession: true,
      kind: containing.kind,
    })
  }
  if (scope === 'current') return { repositories, truncated: false }

  interface PendingDirectory {
    /** Canonical directory to scan. */
    readonly directory: string
    /** Level below the Session directory; the Session directory itself is zero. */
    readonly depth: number
  }
  const pending: PendingDirectory[] = [{ directory: sessionReal, depth: 0 }]
  let scanned = 0
  let truncated = false
  scan: while (pending.length > 0) {
    const next = pending.shift()
    if (next === undefined) break
    if (scanned >= MAX_DIRECTORIES) {
      truncated = true
      break
    }
    const children = await childDirectories(next.directory)
    scanned += 1
    for (const entry of children) {
      const child = join(next.directory, entry.name)
      const childReal = await canonicalDirectory(child)
      if (childReal === null) continue
      const depth = next.depth + 1
      const childKind = await repositoryKindOf(childReal)
      if (childKind !== null) {
        if (!seen.has(childReal)) {
          if (repositories.length >= MAX_REPOSITORIES) {
            truncated = true
            break scan
          }
          seen.add(childReal)
          repositories.push({
            root: childReal,
            relativePath: relativePathOf(sessionReal, childReal),
            containsSession: false,
            kind: childKind,
          })
        }
      }
      if (depth < MAX_DESCENDANT_DEPTH) pending.push({ directory: childReal, depth })
    }
  }
  repositories.sort((left, right) =>
    left.relativePath < right.relativePath ? -1 : left.relativePath > right.relativePath ? 1 : 0,
  )
  return { repositories, truncated }
}

/**
 * Build one wire entry from a discovered repository.
 * @param entry - discovered repository.
 * @param repoId - Host-assigned identity.
 * @returns wire repository entry.
 */
export function repositoryEntryOf(
  entry: DiscoveredRepository,
  repoId: string,
): {
  repoId: string
  name: string
  root: string
  relativePath: string
  containsSession: boolean
  kind: RepositoryKind
} {
  return {
    repoId,
    name: basename(entry.root),
    root: entry.root,
    relativePath: entry.relativePath,
    containsSession: entry.containsSession,
    kind: entry.kind,
  }
}

/**
 * Whether one canonical directory is inside another, including itself.
 * @param parent - candidate containing directory.
 * @param child - candidate contained directory.
 * @returns true when `child` is `parent` or below it on the same root.
 */
export function directoryContains(parent: string, child: string): boolean {
  const rel = relative(parent, child)
  return rel === '' || (!isAbsolute(rel) && !rel.split(sep).includes('..'))
}
