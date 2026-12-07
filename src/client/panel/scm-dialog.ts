/**
 * Forms the Source Control menu opens besides the existing confirmation and
 * remote prompts: cloning, checking out a typed ref, creating a branch from a
 * chosen ref, renaming the current branch and deleting a tag from one remote.
 *
 * The union is pure data so the action hook, the prompt view and the panel
 * surfaces share one vocabulary without importing React.
 */

/** One form the SCM menu can open. */
export type ScmDialogState =
  | { readonly kind: 'clone'; readonly url: string; readonly path: string }
  | { readonly kind: 'checkoutRef'; readonly ref: string }
  | {
      readonly kind: 'createBranchFrom'
      readonly source: string
      readonly name: string
    }
  | {
      readonly kind: 'renameBranch'
      readonly branch: string
      readonly name: string
    }
  | {
      readonly kind: 'deleteRemoteTag'
      readonly remote: string
      readonly tag: string
    }

/**
 * Derive the initial folder name for a clone URL.
 *
 * The last path segment wins, a trailing slash is ignored and a `.git` suffix
 * is dropped, so `https://host/owner/repo.git` suggests `repo`. A URL with no
 * usable segment suggests `repository`.
 * @param url - repository URL as the user typed it.
 * @returns a single path segment safe to show in the folder field.
 */
export function cloneFolderName(url: string): string {
  const trimmed = url.trim().replace(/[/\\]+$/, '')
  const segment = trimmed.split(/[/\\]/).pop() ?? ''
  const name = segment.replace(/\.git$/i, '')
  return name === '' || name === '.' || name === '..' ? 'repository' : name
}
