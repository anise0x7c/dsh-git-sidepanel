/**
 * Asynchronous repository discovery for one Session directory.
 *
 * Candidate directories come from the filesystem: the Session directory itself
 * plus visible, non-symlink descendants up to a fixed depth, with hidden
 * directories, `.git` and `node_modules` pruned. Each candidate is resolved the
 * way Code OSS resolves a workspace folder: Git reports the containing work
 * tree, then the Git and common directories and the superproject identify an
 * ordinary repository, a linked worktree or a submodule. Results are
 * deduplicated by canonical root and sorted by their relative path; leftover
 * submodule working trees whose module storage no longer has an active
 * superproject or a current `.gitmodules` entry are skipped.
 */
import type { Dirent } from 'node:fs'
import { lstat, readdir, realpath } from 'node:fs/promises'
import { basename, isAbsolute, join, relative, resolve, sep } from 'node:path'
import type { RepositoryKind } from '../shared/git.ts'
import { GitGraphError } from './errors.ts'
import { findRepositoryRoot, gitExitCode, gitFailure, runGit } from './git/exec.ts'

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

/** Repository root resolved by Git, with its kind. */
interface ResolvedRepository {
  /** Canonical repository root reported by Git. */
  readonly root: string
  /** Kind Git's metadata identifies. */
  readonly kind: RepositoryKind
  /** Absolute Git directory owned by this work tree. */
  readonly gitDir: string
  /** Absolute shared Git directory holding common configuration and modules. */
  readonly commonDir: string
  /** Canonical superproject root Git reports, or null when none is active. */
  readonly superProject: string | null
}

/**
 * Whether a directory carries a `.git` entry, as a directory or a regular file.
 * This is the filesystem precheck used before Git resolves a candidate and the
 * cheap recheck of an existing repository identity; it does not decide whether
 * the metadata is valid. Symbolic links are not followed.
 * @param directory - absolute directory to inspect.
 * @returns true when `.git` is a directory or a regular file.
 */
export async function isRepositoryRoot(directory: string): Promise<boolean> {
  try {
    const entry = await lstat(join(directory, '.git'))
    return entry.isDirectory() || entry.isFile()
  } catch {
    return false
  }
}

/**
 * Resolve one directory to the repository containing it.
 *
 * `git rev-parse --show-toplevel` reports the work tree root; the Git
 * directory, common directory and superproject then classify the metadata the
 * same way Code OSS does: a common directory different from the Git directory
 * means a linked worktree, an otherwise equal pair with a superproject means a
 * submodule, and the rest is an ordinary repository.
 * @param directory - canonical directory to inspect.
 * @param strict - whether a failure other than "not a work tree" propagates.
 * @returns canonical root and kind, or null when the directory is not a work tree.
 */
async function resolveRepository(
  directory: string,
  strict: boolean,
): Promise<ResolvedRepository | null> {
  try {
    const reportedRoot = await findRepositoryRoot(directory)
    if (reportedRoot === null) return null
    const root = await canonicalDirectory(reportedRoot)
    if (root === null) return null
    const result = await runGit(root, [
      'rev-parse',
      '--git-dir',
      '--git-common-dir',
      '--show-superproject-working-tree',
    ])
    if (!result.ok) throw gitFailure(result, 'rev-parse', undefined, root)
    const [gitDirLine = '', commonDirLine = '', superProject = ''] = result.stdout
      .split('\n')
      .map((line) => line.trim())
    if (gitDirLine === '' || commonDirLine === '') return null
    const gitDir = resolve(root, gitDirLine)
    const commonDir = resolve(root, commonDirLine)
    const kind: RepositoryKind =
      commonDir !== gitDir ? 'worktree' : superProject !== '' ? 'submodule' : 'repository'
    const superProjectRoot = superProject === '' ? null : resolve(root, superProject)
    return {
      root,
      kind,
      gitDir,
      commonDir,
      superProject:
        superProjectRoot === null
          ? null
          : ((await canonicalDirectory(superProjectRoot)) ?? superProjectRoot),
    }
  } catch (error) {
    if (strict) throw error
    if (
      error instanceof GitGraphError &&
      (error.code === 'git-unavailable' || error.code === 'git-cancelled')
    ) {
      throw error
    }
    return null
  }
}

/**
 * Read the submodule paths listed by one repository's current `.gitmodules`.
 *
 * Git's own config parser reads the file so quoting and escapes match Git;
 * a missing `.gitmodules` lists no submodules.
 * @param root - canonical superproject root.
 * @returns repository-relative submodule paths with `/` separators.
 */
async function readSubmodulePaths(root: string): Promise<ReadonlySet<string>> {
  const result = await runGit(root, [
    'config',
    '-z',
    '--file',
    '.gitmodules',
    '--get-regexp',
    '^submodule\\..*\\.path$',
  ])
  if (!result.ok) {
    if (gitExitCode(result) === 1) return new Set()
    throw gitFailure(result, 'config', undefined, root)
  }
  const paths = new Set<string>()
  for (const entry of result.stdout.split('\0')) {
    if (entry === '') continue
    const separator = entry.indexOf('\n')
    if (separator === -1) continue
    const path = entry.slice(separator + 1)
    if (path !== '') paths.add(path)
  }
  return paths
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
 * @returns discovered repositories and whether a limit truncated the result.
 */
export async function discoverRepositories(sessionDirectory: string): Promise<DiscoveryResult> {
  const sessionReal = await canonicalDirectory(sessionDirectory)
  if (sessionReal === null) return { repositories: [], truncated: false }

  const repositories: DiscoveredRepository[] = []
  const seen = new Set<string>()
  const commonDirs = new Set<string>()
  const submodulePaths = new Map<string, ReadonlySet<string>>()
  const containing = await resolveRepository(sessionReal, true)
  if (containing !== null) {
    seen.add(containing.root)
    commonDirs.add(containing.commonDir)
    repositories.push({
      root: containing.root,
      relativePath: relativePathOf(sessionReal, containing.root),
      containsSession: true,
      kind: containing.kind,
    })
  }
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
      if (await isRepositoryRoot(childReal)) {
        const resolved = await resolveRepository(childReal, false)
        if (resolved !== null && !seen.has(resolved.root)) {
          const containsSession = directoryContains(resolved.root, sessionReal)
          const withinScope = containsSession || directoryContains(sessionReal, resolved.root)
          if (withinScope) {
            let staleSubmodule = false
            if (
              [...commonDirs].some((commonDir) =>
                directoryContains(join(commonDir, 'modules'), resolved.gitDir),
              )
            ) {
              if (resolved.superProject === null) {
                staleSubmodule = true
              } else {
                let listed = submodulePaths.get(resolved.superProject)
                if (listed === undefined) {
                  try {
                    listed = await readSubmodulePaths(resolved.superProject)
                  } catch (error) {
                    if (
                      error instanceof GitGraphError &&
                      (error.code === 'git-unavailable' || error.code === 'git-cancelled')
                    ) {
                      throw error
                    }
                    listed = new Set()
                  }
                  submodulePaths.set(resolved.superProject, listed)
                }
                staleSubmodule = !listed.has(relativePathOf(resolved.superProject, resolved.root))
              }
            }
            // A stale submodule's leftover working tree is not a repository
            // of this workspace, nor a place to keep scanning.
            if (staleSubmodule) continue
            if (repositories.length >= MAX_REPOSITORIES) {
              truncated = true
              break scan
            }
            seen.add(resolved.root)
            commonDirs.add(resolved.commonDir)
            repositories.push({
              root: resolved.root,
              relativePath: relativePathOf(sessionReal, resolved.root),
              containsSession,
              kind: resolved.kind,
            })
          }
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
