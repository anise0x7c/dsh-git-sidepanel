/**
 * Working-tree status: porcelain-v2 parsing and reading.
 */
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import type {
  ChangeEntry,
  ChangeKind,
  RepositoryInfo,
  RepositoryOperationState,
  StatusResult,
} from '../../shared/git.ts'
import { gitFailure, readGitDirectory, runGit } from './exec.ts'

/**
 * Build one wire entry from a parsed porcelain-v2 record.
 * @param kind - record kind.
 * @param x - index status character.
 * @param y - worktree status character.
 * @param path - path.
 * @param origPath - rename source.
 * @returns wire entry.
 */
function changeEntry(
  kind: ChangeKind,
  x: string,
  y: string,
  path: string,
  origPath?: string,
): ChangeEntry {
  return {
    kind,
    x,
    y,
    path,
    ...(origPath === undefined ? {} : { origPath }),
    conflict: kind === 'unmerged',
    untracked: kind === 'untracked',
  }
}

/** Status separated into the repository summary and its changed files. */
export interface ParsedStatus {
  /** Repository summary with an empty root until `readStatus` fills it in. */
  repo: RepositoryInfo
  /** Changed files in Git's record order. */
  files: ChangeEntry[]
}

/**
 * Parse `git status --porcelain=v2 --branch -z` output.
 *
 * `-z` keeps paths unquoted and NUL-terminated, so a rename is two records;
 * the parser must therefore consume the original path when it sees a `2 `
 * record instead of treating it as a separate entry.
 *
 * @param output - NUL-terminated records.
 * @returns status payload.
 */
export function parseStatus(output: string): ParsedStatus {
  const tokens = output.split('\0')
  const files: ChangeEntry[] = []
  const repo: RepositoryInfo = {
    root: '',
    branch: null,
    detached: false,
    unborn: false,
    upstream: null,
    ahead: 0,
    behind: 0,
    headOid: null,
    state: 'idle',
  }
  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens[index]
    if (token === undefined || token === '') continue
    if (token.startsWith('# branch.oid ')) {
      const oid = token.slice('# branch.oid '.length)
      repo.unborn = oid === '(initial)'
      repo.headOid = repo.unborn ? null : oid
      continue
    }
    if (token.startsWith('# branch.head ')) {
      const head = token.slice('# branch.head '.length)
      repo.detached = head === '(detached)'
      repo.branch = repo.detached ? null : head
      continue
    }
    if (token.startsWith('# branch.upstream ')) {
      repo.upstream = token.slice('# branch.upstream '.length)
      continue
    }
    if (token.startsWith('# branch.ab ')) {
      const match = /^# branch\.ab \+(\d+) -(\d+)$/.exec(token)
      if (match !== null) {
        repo.ahead = Number(match[1])
        repo.behind = Number(match[2])
      }
      continue
    }
    if (token.startsWith('1 ')) {
      const match = /^1 (.)(.) \S+ (\S+) (\S+) (\S+) (\S+) (\S+) (.*)$/s.exec(token)
      if (match !== null)
        files.push(changeEntry('ordinary', match[1] ?? '', match[2] ?? '', match[8] ?? ''))
      continue
    }
    if (token.startsWith('2 ')) {
      const match = /^2 (.)(.) \S+ (\S+) (\S+) (\S+) (\S+) (\S+) ([^ ]+) (.*)$/s.exec(token)
      const origPath = tokens[index + 1]
      index += 1
      if (match !== null)
        files.push(
          changeEntry(
            'renamed',
            match[1] ?? '',
            match[2] ?? '',
            match[9] ?? '',
            typeof origPath === 'string' && origPath !== '' ? origPath : undefined,
          ),
        )
      continue
    }
    if (token.startsWith('u ')) {
      // u <XY> <sub> <m1> <m2> <m3> <mW> <h1> <h2> <h3> <path>
      const match = /^u (.)(.) \S+ (\S+) (\S+) (\S+) (\S+) (\S+) (\S+) (\S+) (.*)$/s.exec(token)
      if (match !== null)
        files.push(changeEntry('unmerged', match[1] ?? '', match[2] ?? '', match[10] ?? ''))
      continue
    }
    if (token.startsWith('? ')) {
      const rawPath = token.slice(2)
      const directory = rawPath.endsWith('/')
      const path = directory ? rawPath.slice(0, -1) : rawPath
      if (path !== '')
        files.push({
          ...changeEntry('untracked', '?', '?', path),
          ...(directory ? { untrackedDirectory: true } : {}),
        })
    }
  }
  return { repo, files }
}

/**
 * Detect the multi-step operation a Git directory is in the middle of.
 *
 * A rebase leaves one of two marker directories, while merge, cherry-pick and
 * revert leave a marker HEAD file. A rebase marker wins over the rest because a
 * conflicted rebase step also writes some of those files.
 * @param gitDirectory - absolute Git metadata directory.
 * @returns the reported operation, `idle` when no marker exists.
 */
export function repositoryStateAt(gitDirectory: string): RepositoryOperationState {
  const has = (name: string): boolean => existsSync(join(gitDirectory, name))
  if (has('rebase-merge') || has('rebase-apply')) return 'rebase'
  if (has('MERGE_HEAD')) return 'merge'
  if (has('CHERRY_PICK_HEAD')) return 'cherry-pick'
  if (has('REVERT_HEAD')) return 'revert'
  return 'idle'
}

/** Options of one bounded status read. */
export interface ReadStatusOptions {
  /** Bound one Git output stream; tests inject a small value to force the fallback. */
  maxOutputBytes?: number
}

/**
 * Read the full status of one already-resolved repository.
 *
 * The full untracked listing is requested first. A repository whose working
 * tree has so many untracked files that Git's answer exceeds the Host output
 * bound falls back to Git's collapsed directory listing instead of failing the
 * whole status read; the returned payload says the list is collapsed and the
 * directory rows remain safe for staging and discarding. If the collapsed read
 * is still too large, the read fails with the shared bounded output-limit
 * failure rather than a crash or partial list.
 * @param root - absolute repository root.
 * @param cwd - Session working directory recorded in the summary.
 * @param options - output bound overrides.
 * @returns status payload.
 */
export async function readStatus(
  root: string,
  cwd: string = root,
  options: ReadStatusOptions = {},
): Promise<StatusResult> {
  const gitDirectoryPromise = readGitDirectory(root)
  const runOptions =
    options.maxOutputBytes === undefined ? {} : { maxOutputBytes: options.maxOutputBytes }
  const args = (untracked: 'all' | 'normal'): string[] => [
    'status',
    '--porcelain=v2',
    '--branch',
    '-z',
    `--untracked-files=${untracked}`,
  ]
  let result = await runGit(root, args('all'), runOptions)
  let untrackedCollapsed = false
  if (!result.ok && result.failure === 'output-limit') {
    const fallback = await runGit(root, args('normal'), runOptions)
    if (!fallback.ok) throw gitFailure(fallback, 'status')
    result = fallback
    untrackedCollapsed = true
  }
  if (!result.ok) throw gitFailure(result, 'status')
  const { repo, files } = parseStatus(result.stdout)
  const gitDirectory = await gitDirectoryPromise
  const state = gitDirectory === null ? 'idle' : repositoryStateAt(gitDirectory)
  return {
    repo: { ...repo, root, cwd, state },
    files,
    untrackedCollapsed,
  }
}
