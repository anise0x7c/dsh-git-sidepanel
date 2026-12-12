/**
 * Vocabulary of the remote forms the commit graph header's overflow menu opens.
 *
 * The union is pure data, so the panel surfaces, the remote hooks and the form
 * view share one definition without importing React.
 */

/** Kinds of remote form the overflow menu can open. */
export type RemoteDialogKind = 'add' | 'remove' | 'publish'

/** Open remote form and the values it is editing. */
export interface RemoteDialogState {
  /** Which form is open. */
  readonly kind: RemoteDialogKind
  /** New remote name for add; the chosen configured remote for remove/publish. */
  readonly name: string
  /** URL typed into the Add Remote form; empty for the other forms. */
  readonly url: string
}
