/**
 * Tag listing and deletion, local and remote.
 *
 * Tag names arrive validated; remote commands use the shared network time
 * bound and report a missing remote before Git runs.
 */
import { GitGraphError } from '../errors.ts'
import { gitOrThrow } from './exec.ts'
import { readRemotes, runRemote } from './remotes.ts'

/**
 * List every tag name in sorted order.
 * @param root - repository root.
 * @returns tag names.
 */
export async function readTags(root: string): Promise<string[]> {
  const output = await gitOrThrow(root, ['tag', '--list'])
  return output
    .split('\n')
    .map((line) => (line.endsWith('\r') ? line.slice(0, -1) : line))
    .filter((line) => line !== '')
    .sort()
}

/**
 * Delete one local tag.
 * @param root - repository root.
 * @param tag - validated tag name.
 */
export async function deleteTag(root: string, tag: string): Promise<void> {
  await gitOrThrow(root, ['tag', '-d', '--', tag])
}

/**
 * Delete one tag on a configured remote.
 * @param root - repository root.
 * @param remote - validated remote name.
 * @param tag - validated tag name.
 */
export async function deleteRemoteTag(root: string, remote: string, tag: string): Promise<void> {
  const remotes = await readRemotes(root)
  if (!remotes.some((entry) => entry.name === remote)) {
    throw new GitGraphError('unknown-remote', `No remote named "${remote}" is configured.`, 404)
  }
  await runRemote(root, ['push', remote, '--delete', `refs/tags/${tag}`])
}

/**
 * Push every local tag to the default remote.
 * @param root - repository root.
 */
export async function pushTags(root: string): Promise<void> {
  await runRemote(root, ['push', '--tags'])
}
