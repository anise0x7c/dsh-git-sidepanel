/**
 * Stash listing and mutations.
 *
 * Stash entries are addressed by their reflog selector, which the wire layer
 * validates before it reaches these commands. No command runs through a shell.
 */
import type { StashEntry } from '../../shared/git.ts'
import { gitOrThrow } from './exec.ts'

/** One stash record: selector, commit id, author, author time and subject. */
const STASH_FORMAT = '%gd%x09%H%x09%an%x09%at%x09%s'

/**
 * Parse one `git stash list` record with the Host's format.
 *
 * A malformed record is skipped instead of becoming a half-filled entry. The
 * subject keeps any tab it contains because only the first four separators are
 * structural.
 * @param line - one output line.
 * @returns the parsed entry, or null when the line does not match.
 */
export function parseStashLine(line: string): StashEntry | null {
  const fields: string[] = []
  let rest = line
  for (let index = 0; index < 4; index += 1) {
    const separator = rest.indexOf('\t')
    if (separator < 0) return null
    fields.push(rest.slice(0, separator))
    rest = rest.slice(separator + 1)
  }
  const [ref, oid, author, authoredAt] = fields
  if (
    ref === undefined ||
    oid === undefined ||
    author === undefined ||
    authoredAt === undefined ||
    !/^stash@\{\d+\}$/.test(ref) ||
    !/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/.test(oid) ||
    !/^\d+$/.test(authoredAt)
  ) {
    return null
  }
  return { ref, oid, author, authoredAt: Number(authoredAt), message: rest }
}

/**
 * List the stash entries newest first.
 * @param root - repository root.
 * @returns parsed stash entries.
 */
export async function readStashes(root: string): Promise<StashEntry[]> {
  const output = await gitOrThrow(root, ['stash', 'list', `--format=${STASH_FORMAT}`])
  const stashes: StashEntry[] = []
  for (const rawLine of output.split('\n')) {
    const line = rawLine.endsWith('\r') ? rawLine.slice(0, -1) : rawLine
    if (line === '') continue
    const entry = parseStashLine(line)
    if (entry !== null) stashes.push(entry)
  }
  return stashes
}

/**
 * Stash the current working-tree changes.
 *
 * `--staged` is passed through without a version precheck; when the installed
 * Git does not know it, Git's refusal is the reported failure.
 * @param root - repository root.
 * @param includeUntracked - also stash untracked files.
 * @param staged - stash only staged changes.
 */
export async function stashPush(
  root: string,
  includeUntracked: boolean,
  staged: boolean,
): Promise<void> {
  await gitOrThrow(root, [
    'stash',
    'push',
    ...(includeUntracked ? ['--include-untracked'] : []),
    ...(staged ? ['--staged'] : []),
    // The Host always runs Git with literal pathspecs, which also makes the
    // internal `git clean :/` of an untracked stash match nothing. An explicit
    // top-level pathspec keeps that cleanup working without matching a pattern.
    '--',
    '.',
  ])
}

/**
 * Apply one stash entry without dropping it.
 * @param root - repository root.
 * @param ref - validated stash selector, or undefined for the latest entry.
 */
export async function stashApply(root: string, ref?: string): Promise<void> {
  await gitOrThrow(root, ['stash', 'apply', ...(ref === undefined ? [] : [ref])])
}

/**
 * Apply one stash entry and drop it on success.
 * @param root - repository root.
 * @param ref - validated stash selector, or undefined for the latest entry.
 */
export async function stashPop(root: string, ref?: string): Promise<void> {
  await gitOrThrow(root, ['stash', 'pop', ...(ref === undefined ? [] : [ref])])
}

/**
 * Drop one stash entry.
 * @param root - repository root.
 * @param ref - validated `stash@{n}` selector.
 */
export async function stashDrop(root: string, ref: string): Promise<void> {
  await gitOrThrow(root, ['stash', 'drop', ref])
}

/**
 * Drop every stash entry of the repository.
 * @param root - repository root.
 */
export async function stashDropAll(root: string): Promise<void> {
  await gitOrThrow(root, ['stash', 'clear'])
}
