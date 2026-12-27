/**
 * File-level diffs: reading from Git or the filesystem, and unified-diff parsing.
 */
import type {
  CommitDiff,
  ConflictBlockInfo,
  DiffHunk,
  DiffLine,
  ParsedDiff,
  WorkingTreeDiff,
} from '../../shared/git.ts'
import { GitGraphError } from '../errors.ts'
import { unmergedPaths } from './changes.ts'
import { parseConflictFile } from './conflict-blocks.ts'
import { gitExitCode, gitFailure, runGit } from './exec.ts'
import { hasOrdinaryParents, readTrackedTextFile, readUntrackedPreview } from './files.ts'
import { resolveRepositoryPath, resolveRepositoryPaths } from './paths.ts'

const MAX_DIFF_BYTES = 2 * 1024 * 1024
// A full object id is lowercase hex: 40 characters under SHA-1 and 64 under
// SHA-256 (`extensions.objectFormat = sha256`).
const FULL_OID = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/

/** Parsed diff fields plus the Host's truncation flag. */
export interface ReadDiff extends ParsedDiff {
  /** Whether the Host capped the diff size. */
  truncated: boolean
}

/**
 * Keep complete diff lines within the Host's diff size cap.
 * @param output - complete Git diff output.
 * @returns the parseable text and whether anything was dropped.
 */
export function clipDiffOutput(output: string): { text: string; truncated: boolean } {
  const bytes = Buffer.from(output, 'utf8')
  if (bytes.length <= MAX_DIFF_BYTES) return { text: output, truncated: false }
  // Cut on the ASCII newline byte before decoding so no line or UTF-8
  // character is split at the cap.
  const lastNewline = bytes.subarray(0, MAX_DIFF_BYTES).lastIndexOf(0x0a)
  return {
    text: lastNewline === -1 ? '' : bytes.subarray(0, lastNewline + 1).toString('utf8'),
    truncated: true,
  }
}

/**
 * Run one Git diff command and parse its output.
 * @param root - repository root.
 * @param args - Git arguments after the subcommand.
 * @returns parsed diff fields plus truncation.
 */
async function runDiff(root: string, args: string[]): Promise<ReadDiff> {
  const result = await runGit(root, args)
  if (!result.ok) throw gitFailure(result, args[0] ?? 'diff')
  const { text, truncated } = clipDiffOutput(result.stdout)
  return { truncated, ...parseUnifiedDiff(text) }
}

/**
 * Validate one repository-relative diff path before Git sees it.
 *
 * The path must pass the same literal repository-relative checks as file
 * actions, including rejecting option-shaped values, and its existing parent
 * directories must not contain a symbolic link.
 * @param root - repository root.
 * @param value - untrusted path.
 * @returns the validated repository-relative path.
 */
async function validateDiffPath(root: string, value: unknown): Promise<string> {
  const [path] = resolveRepositoryPaths(root, [value])
  if (path === undefined) {
    throw new GitGraphError('bad-request', 'A file path is required.', 400)
  }
  const absolute = resolveRepositoryPath(root, path)
  await hasOrdinaryParents(root, absolute, path)
  return path
}

/**
 * Validate a diff target path and its optional rename source.
 * @param root - repository root.
 * @param path - target path.
 * @param origPath - optional rename source.
 * @returns validated paths and the pathspec list covering both sides.
 */
async function validateDiffPaths(
  root: string,
  path: unknown,
  origPath: string | undefined,
): Promise<{ path: string; paths: string[] }> {
  const validPath = await validateDiffPath(root, path)
  if (origPath === undefined) return { path: validPath, paths: [validPath] }
  const validOrigPath = await validateDiffPath(root, origPath)
  return {
    path: validPath,
    paths: validOrigPath === validPath ? [validPath] : [validOrigPath, validPath],
  }
}

/**
 * Read one file comparison as a unified diff.
 * @param root - repository root.
 * @param path - repository-relative path.
 * @param staged - compare the index instead of the working tree.
 * @param untracked - render the file's content as additions.
 * @param origPath - repository-relative original path of a rename.
 * @returns diff payload.
 */
export async function readDiff(
  root: string,
  path: string,
  staged: boolean,
  untracked: boolean,
  origPath?: string,
): Promise<WorkingTreeDiff> {
  const valid = await validateDiffPaths(root, path, origPath)
  // The browser's flag is a request. A path Git still reports as untracked is
  // read directly; a tracked path is refused with `not-untracked` rather than
  // silently rendered as another diff, so the mismatch is never hidden.
  if (untracked) {
    const { contents, truncated } = await readUntrackedPreview(root, valid.path)
    if (contents.includes(0)) {
      return {
        path: valid.path,
        staged: false,
        untracked: true,
        binary: true,
        truncated,
        additions: 0,
        deletions: 0,
        hunks: [],
      }
    }
    const text = contents.toString('utf8')
    const lines = text.split('\n')
    if (lines.length > 0 && lines[lines.length - 1] === '') lines.pop()
    return {
      path: valid.path,
      staged: false,
      untracked: true,
      binary: false,
      truncated,
      additions: lines.length,
      deletions: 0,
      hunks: [
        {
          header: `@@ -0,0 +1,${lines.length} @@`,
          oldStart: 0,
          oldCount: 0,
          newStart: 1,
          newCount: lines.length,
          lines: lines.map(
            (lineText, index): DiffLine => ({ t: '+', text: lineText, newLine: index + 1 }),
          ),
        },
      ],
    }
  }
  // `git diff` prints a combined diff for an unmerged path, which the unified
  // parser cannot represent. Comparing against HEAD keeps the working copy's
  // conflict markers visible in the ordinary diff shape instead.
  const conflicted = !staged && !untracked && (await unmergedPaths(root, [valid.path])).length > 0
  const diff = await runDiff(root, [
    'diff',
    '--no-color',
    '--no-ext-diff',
    '--no-textconv',
    '-M',
    '--unified=3',
    ...(staged ? ['--cached'] : []),
    ...(conflicted ? ['HEAD'] : []),
    '--',
    ...valid.paths,
  ])
  let conflictBlocks: ConflictBlockInfo[] | undefined
  if (conflicted) {
    const text = await readTrackedTextFile(root, valid.path)
    if (text !== undefined) {
      const parsed = parseConflictFile(text)
      for (const hunk of diff.hunks) {
        let newLine = hunk.newStart
        for (const line of hunk.lines) {
          if (line.t === '-') continue
          const info = parsed.lineRoles.get(newLine)
          if (info !== undefined) line.conflict = { ...info }
          newLine += 1
        }
      }
      if (parsed.blocks.length > 0) {
        conflictBlocks = parsed.blocks.map(({ index, startLine, marker }) => ({
          index,
          startLine,
          marker,
        }))
      }
    }
  }
  return {
    path: valid.path,
    staged,
    untracked: false,
    ...diff,
    ...(conflictBlocks === undefined ? {} : { conflictBlocks }),
  }
}

/**
 * Read the diff one commit introduced into one file.
 *
 * The comparison is against the commit's first parent, or against the empty
 * tree for a root commit, so a merge commit shows what it brought into the
 * checked-out line of history. A rename's original path is included as a
 * pathspec so Git can detect the pair instead of reading the new path alone as
 * an addition.
 * @param root - repository root.
 * @param path - repository-relative path in the commit.
 * @param oid - full commit identifier.
 * @param origPath - repository-relative original path of a rename.
 * @returns diff payload scoped to the commit.
 */
export async function readCommitDiff(
  root: string,
  path: string,
  oid: string,
  origPath?: string,
): Promise<CommitDiff> {
  if (typeof oid !== 'string' || !FULL_OID.test(oid)) {
    throw new GitGraphError('bad-request', 'A full commit identifier is required.', 400)
  }
  const valid = await validateDiffPaths(root, path, origPath)
  const verified = await runGit(root, ['rev-parse', '--verify', '--quiet', `${oid}^{commit}`])
  if (!verified.ok) {
    if (gitExitCode(verified) === undefined) throw gitFailure(verified, 'rev-parse')
    throw new GitGraphError('unknown-commit', `No commit "${oid}" exists in this repository.`, 404)
  }
  const lineage = await runGit(root, ['rev-list', '--parents', '-n', '1', oid])
  if (!lineage.ok) {
    throw gitFailure(lineage, 'rev-list')
  }
  const parent = lineage.stdout.trim().split(' ')[1]
  const common = ['-M', '--no-color', '--no-ext-diff', '--no-textconv', '--unified=3']
  const diff =
    parent === undefined
      ? await runDiff(root, [
          'diff-tree',
          '-p',
          '--root',
          '--no-commit-id',
          ...common,
          oid,
          '--',
          ...valid.paths,
        ])
      : await runDiff(root, ['diff', ...common, parent, oid, '--', ...valid.paths])
  return { path: valid.path, commit: oid, ...diff }
}

/**
 * Parse unified diff text into hunks.
 *
 * A hunk consumes lines by its old/new counts: inside it, a line starting
 * with `---` or `+++` is deleted or added content, not a file header. File
 * headers are read only outside a hunk, a `\ No newline at end of file` marker
 * consumes no count, and content outside a hunk (such as `index` or
 * `diff --git` lines) is skipped.
 *
 * @param text - `git diff` output.
 * @returns parsed diff.
 */
export function parseUnifiedDiff(text: string): ParsedDiff {
  const lines = text.split('\n')
  const hunks: DiffHunk[] = []
  let current: DiffHunk | null = null
  let oldRemaining = 0
  let newRemaining = 0
  let additions = 0
  let deletions = 0
  let oldPath: string | undefined
  let newPath: string | undefined
  let renameFrom: string | undefined
  let renameTo: string | undefined
  for (const line of lines) {
    if (line.startsWith('diff --git ')) {
      current = null
      oldRemaining = 0
      newRemaining = 0
      continue
    }
    if (line.startsWith('@@ ')) {
      const match = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@(.*)$/.exec(line)
      if (match === null) continue
      current = {
        header: line,
        oldStart: Number(match[1]),
        oldCount: match[2] === undefined ? 1 : Number(match[2]),
        newStart: Number(match[3]),
        newCount: match[4] === undefined ? 1 : Number(match[4]),
        lines: [],
      }
      hunks.push(current)
      oldRemaining = current.oldCount
      newRemaining = current.newCount
      if (oldRemaining === 0 && newRemaining === 0) current = null
      continue
    }
    if (current !== null) {
      const marker = line.charAt(0)
      if (marker === '\\') continue
      if (marker === ' ') {
        if (oldRemaining > 0 && newRemaining > 0) {
          current.lines.push({ t: ' ', text: line.slice(1) })
          oldRemaining -= 1
          newRemaining -= 1
        }
      } else if (marker === '-') {
        if (oldRemaining > 0) {
          current.lines.push({ t: '-', text: line.slice(1) })
          oldRemaining -= 1
          deletions += 1
        }
      } else if (marker === '+') {
        if (newRemaining > 0) {
          current.lines.push({ t: '+', text: line.slice(1) })
          newRemaining -= 1
          additions += 1
        }
      }
      if (oldRemaining === 0 && newRemaining === 0) current = null
      continue
    }
    if (line.startsWith('rename from ')) {
      renameFrom = line.slice('rename from '.length)
      continue
    }
    if (line.startsWith('rename to ')) {
      renameTo = line.slice('rename to '.length)
      continue
    }
    if (line.startsWith('--- ')) {
      oldPath = line.slice(4).replace(/^a\//, '')
      continue
    }
    if (line.startsWith('+++ ')) {
      newPath = line.slice(4).replace(/^b\//, '')
    }
  }
  return {
    binary: /Binary files .* differ/.test(text) || text.startsWith('GIT binary patch'),
    additions,
    deletions,
    ...(oldPath === undefined ? {} : { oldPath }),
    ...(newPath === undefined ? {} : { newPath }),
    ...(renameFrom === undefined ? {} : { renameFrom }),
    ...(renameTo === undefined ? {} : { renameTo }),
    hunks,
  }
}
