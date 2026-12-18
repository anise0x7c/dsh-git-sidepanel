/**
 * Forms the Source Control menu opens besides the existing confirmation and
 * remote prompts: cloning, checking out a typed ref, creating a branch from a
 * chosen ref, renaming the current branch and deleting a tag from one remote.
 *
 * The union is pure data so the action hook, the prompt view and the panel
 * surfaces share one vocabulary without importing React.
 */

import type { InitIgnoreTemplate, InitObjectFormat } from '../types/domain.ts'

/** Values of the New Repository form. */
export interface InitDialogValues {
  /** Initial branch name. */
  readonly branch: string
  /** Starter `.gitignore` template. */
  readonly gitignore: InitIgnoreTemplate
  /** Object hash algorithm of the new repository. */
  readonly objectFormat: InitObjectFormat
  /** Whether to write a starter README. */
  readonly readme: boolean
  /** Whether to commit the starter files as the first commit. */
  readonly initialCommit: boolean
}

/** `.gitignore` template choices in display order. */
export const INIT_IGNORE_TEMPLATES: readonly InitIgnoreTemplate[] = ['none', 'node', 'python', 'go']

/** Object hash algorithm choices in display order. */
export const INIT_OBJECT_FORMATS: readonly InitObjectFormat[] = ['sha1', 'sha256']

/** One form the SCM menu can open. */
export type ScmDialogState =
  | { readonly kind: 'clone'; readonly url: string; readonly path: string }
  | ({ readonly kind: 'init' } & InitDialogValues)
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
