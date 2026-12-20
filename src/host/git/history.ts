/**
 * Commit history for the graph view, and one commit's metadata and file list.
 */
import type {
  ChangedFile,
  CommitDetails,
  CommitDetailsCommit,
  CommitSummary,
} from '../../shared/git.ts'
import { GitGraphError } from '../errors.ts'
import { gitExitCode, gitFailure, runGit } from './exec.ts'

/** Commits one graph page returns. */
export const MAX_GRAPH_COMMITS = 60
/** Largest number of commits one history session can load across all pages. */
export const MAX_HISTORY_COMMITS = 600
const MAX_COMMIT_FILES = 1000
// A full object id is lowercase hex: 40 characters under SHA-1 and 64 under
// SHA-256 (`extensions.objectFormat = sha256`).
const FULL_OID = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/
const COMMIT_META_FORMAT = '%H%x00%h%x00%an%x00%at%x00%D%x00%P%x00%s%x00%b'
// One record per line, tab-separated. The subject stays last so a tab inside
// it cannot shift the fields before it.
const HISTORY_FORMAT = '%H%x09%h%x09%an%x09%at%x09%D%x09%P%x09%s'

/** One page of the commit graph. */
export interface HistoryPage {
  /** Graph rows in topological display order, newest page first. */
  commits: CommitSummary[]
  /** Whether commits older than this page remain. */
  hasMore: boolean
  /** Whether older commits exist beyond the total history bound. */
  truncated: boolean
  /** Total number of commits the history allows across all pages. */
  limit: number
}

/** Options of one bounded history read. */
export interface HistoryReadOptions {
  /** Total commits allowed across all pages; tests inject a small value. */
  maxCommits?: number
}

/**
 * Read one page of recent commits across local branches, tags, and
 * remote-tracking branches, the way Code OSS's Source Control Graph reads its
 * "All" filter. The revision set and ordering do not depend on the offset, so
 * the next page always continues the topological order below the previous one.
 *
 * `--topo-order` keeps parents after all of their children and a line of
 * history together, which is what lets the browser draw the commit graph from
 * the parent list alone; `--decorate=full` reports full reference names so a
 * local branch containing a slash is not mistaken for a remote-tracking one.
 * One extra row is read so the page can report whether older commits remain
 * without a second Git call.
 *
 * The loaded history is bounded across all pages: a request at or beyond the
 * bound skips Git entirely and answers an empty page with `hasMore: false`,
 * and the final page inside the bound reports `truncated: true` when older
 * commits still exist. This keeps a manually requested or buggy deep offset
 * from making Git walk the whole repository again.
 * @param root - repository root.
 * @param offset - number of newest commits to skip before the page.
 * @param options - total history bound override.
 * @returns one page of graph rows, whether older commits remain and the bound.
 */
export async function readHistory(
  root: string,
  offset = 0,
  options: HistoryReadOptions = {},
): Promise<HistoryPage> {
  const requestedLimit = options.maxCommits ?? MAX_HISTORY_COMMITS
  const limit =
    Number.isFinite(requestedLimit) && requestedLimit > 0
      ? Math.floor(requestedLimit)
      : MAX_HISTORY_COMMITS
  if (offset >= limit) return { commits: [], hasMore: false, truncated: true, limit }
  const remaining = limit - offset
  const pageSize = Math.min(MAX_GRAPH_COMMITS, remaining)
  const result = await runGit(
    root,
    [
      'log',
      '--branches',
      '--tags',
      '--remotes',
      '--topo-order',
      '--decorate=full',
      `--pretty=format:${HISTORY_FORMAT}`,
      '--skip',
      String(offset),
      '-n',
      String(pageSize + 1),
    ],
    { timeout: 30_000 },
  )
  if (!result.ok) {
    // An unborn branch has no commits; every other failure is real.
    if (
      gitExitCode(result) !== undefined &&
      /does not have any commits yet|bad default revision/i.test(result.stderr)
    ) {
      return { commits: [], hasMore: false, truncated: false, limit }
    }
    throw gitFailure(result, 'log')
  }
  const commits = parseHistory(result.stdout)
  if (remaining > MAX_GRAPH_COMMITS) {
    const hasMore = commits.length > MAX_GRAPH_COMMITS
    return {
      commits: hasMore ? commits.slice(0, MAX_GRAPH_COMMITS) : commits,
      hasMore,
      truncated: false,
      limit,
    }
  }
  const capped = commits.length > remaining
  return {
    commits: capped ? commits.slice(0, remaining) : commits,
    hasMore: false,
    truncated: capped,
    limit,
  }
}

/**
 * Parse `git log` output written with {@link HISTORY_FORMAT}: one commit per
 * line, `oid`, short oid, author, author time, decorations, parents, subject.
 * Malformed lines are skipped rather than failing the whole read.
 * @param stdout - command output.
 * @returns graph rows in display order.
 */
export function parseHistory(stdout: string): CommitSummary[] {
  const commits: CommitSummary[] = []
  for (const line of stdout.split('\n')) {
    if (line === '') continue
    const fields = line.split('\t')
    if (fields.length < 7) continue
    const oid = fields[0] ?? ''
    if (!FULL_OID.test(oid)) continue
    const parentField = fields[5] ?? ''
    commits.push({
      oid,
      shortOid: fields[1] ?? '',
      author: fields[2] ?? '',
      authoredAt: Number(fields[3]) || 0,
      refs: fields[4] ?? '',
      parents: parentField === '' ? [] : parentField.split(' '),
      subject: fields.slice(6).join('\t'),
    })
  }
  return commits
}

/**
 * Parse one `git log --format=%H%x00...` commit record.
 *
 * The format writes NUL-separated fields and Git terminates the record with a
 * newline; the body may itself end with newlines, so only the record terminator
 * is removed.
 * @param stdout - command output.
 * @returns commit metadata, or null when the record is malformed.
 */
export function parseCommitMeta(stdout: string): CommitDetailsCommit | null {
  const parts = stdout.split('\0')
  if (parts.length < 7) return null
  const [oid, shortOid, author, authoredAt, refs, parents, subject] = parts
  const body = parts.slice(7).join('\0').replace(/\n+$/, '')
  if (
    oid === undefined ||
    shortOid === undefined ||
    author === undefined ||
    authoredAt === undefined ||
    refs === undefined ||
    parents === undefined ||
    subject === undefined
  )
    return null
  if (!FULL_OID.test(oid)) return null
  return {
    oid,
    shortOid,
    author,
    authoredAt: Number(authoredAt) || 0,
    refs,
    parents: parents.split(' ').filter((parent) => parent !== ''),
    subject,
    body,
  }
}

/**
 * Parse `git diff-tree --name-status -z` output.
 *
 * Each record is a status field followed by one path, except renames and copies
 * (status `R`/`C`, possibly with a similarity score) which carry the original
 * path before the new one.
 * @param stdout - NUL-separated name-status output.
 * @returns changed files in Git's order.
 */
export function parseNameStatus(stdout: string): ChangedFile[] {
  const tokens = stdout.split('\0')
  const files: ChangedFile[] = []
  let index = 0
  while (index < tokens.length) {
    const status = tokens[index]
    index += 1
    if (status === undefined || status === '') continue
    const letter = status.charAt(0)
    if (letter === 'R' || letter === 'C') {
      const origPath = tokens[index]
      const path = tokens[index + 1]
      index += 2
      if (origPath !== undefined && origPath !== '' && path !== undefined && path !== '') {
        files.push({ path, origPath, letter })
      }
      continue
    }
    const path = tokens[index]
    index += 1
    if (path !== undefined && path !== '') files.push({ path, letter })
  }
  return files
}

/**
 * Read one commit's metadata and the files it changed.
 *
 * The file list compares the commit with its first parent; a root commit is
 * compared with the empty tree. A merge commit therefore lists what it brought
 * into the checked-out line of history, which is what the per-file diff shows.
 * @param root - repository root.
 * @param oid - full commit identifier.
 * @returns commit details.
 */
export async function readCommitDetails(root: string, oid: string): Promise<CommitDetails> {
  if (typeof oid !== 'string' || !FULL_OID.test(oid)) {
    throw new GitGraphError('bad-request', 'A full commit identifier is required.', 400)
  }
  const verified = await runGit(root, ['rev-parse', '--verify', '--quiet', `${oid}^{commit}`])
  if (!verified.ok) {
    if (gitExitCode(verified) === undefined) throw gitFailure(verified, 'rev-parse')
    throw new GitGraphError('unknown-commit', `No commit "${oid}" exists in this repository.`, 404)
  }
  const meta = await runGit(root, [
    'log',
    '-1',
    '--decorate=full',
    `--format=${COMMIT_META_FORMAT}`,
    oid,
  ])
  if (!meta.ok) {
    throw gitFailure(meta, 'log')
  }
  const commit = parseCommitMeta(meta.stdout)
  if (commit === null)
    throw new GitGraphError('git-command-failed', 'The commit record could not be read.', 409)
  const parent = commit.parents[0]
  const listed =
    parent === undefined
      ? await runGit(root, [
          'diff-tree',
          '--root',
          '-r',
          '--name-status',
          '-M',
          '-z',
          '--no-commit-id',
          oid,
        ])
      : await runGit(root, ['diff-tree', '-r', '--name-status', '-M', '-z', parent, oid])
  if (!listed.ok) {
    throw gitFailure(listed, 'diff-tree')
  }
  const files = parseNameStatus(listed.stdout)
  return {
    commit,
    files: files.length > MAX_COMMIT_FILES ? files.slice(0, MAX_COMMIT_FILES) : files,
    truncated: files.length > MAX_COMMIT_FILES,
  }
}
