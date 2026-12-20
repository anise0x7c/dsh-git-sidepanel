/**
 * Pure tree builder for the Repositories partition. It nests each repository
 * under the nearest discovered repository containing it, using the
 * Session-relative paths discovery already supplies. It never touches React or
 * the plugin context.
 */

import type { RepositoryEntry } from '../types/domain.ts'

/** One repository in rendered order, with its nesting depth. */
export interface RepositoryTreeRow {
  /** The discovered repository. */
  readonly entry: RepositoryEntry
  /** Rendered nesting level; top-level repositories are 0. */
  readonly depth: number
  /** Whether at least one discovered repository is nested below this one. */
  readonly hasChildren: boolean
  /** Whether this repository's descendants are hidden. */
  readonly collapsed: boolean
}

/** Options for {@link buildRepositoryTree}. */
export interface RepositoryTreeOptions {
  /** Repository identities whose descendants are hidden. */
  readonly collapsed?: ReadonlySet<string>
}

/** Mutable node used while building the display tree. */
interface RepositoryTreeNode {
  /** The discovered repository. */
  readonly entry: RepositoryEntry
  /** Repositories whose nearest enclosing repository is this one. */
  readonly children: RepositoryTreeNode[]
}

/**
 * Split a Session-relative path into its non-empty segments. Discovery uses
 * `/` separators; empty segments from a doubled or trailing separator are
 * ignored defensively.
 * @param path - Session-relative repository path.
 * @returns path segments in root-to-leaf order.
 */
function pathSegments(path: string): string[] {
  return path.split('/').filter((segment) => segment !== '' && segment !== '.')
}

/**
 * Whether one relative path is a strict ancestor of another at a segment
 * boundary. The empty path names the Session directory itself and is not
 * compared as a prefix here.
 * @param parent - candidate ancestor path segments.
 * @param child - candidate descendant path segments.
 * @returns true when `parent` is a strict path-segment prefix of `child`.
 */
function isPathAncestor(parent: readonly string[], child: readonly string[]): boolean {
  return (
    parent.length > 0 &&
    parent.length < child.length &&
    parent.every((segment, index) => segment === child[index])
  )
}

/**
 * Find the nearest discovered repository containing one repository. The
 * repository that contains the Session directory encloses every descendant
 * repository discovery can return; a deeper discovered repository wins when
 * both contain the same entry.
 * @param node - repository whose parent is sought.
 * @param nodes - every discovered repository.
 * @returns the nearest enclosing node, or undefined for a top-level repository.
 */
function parentOf(
  node: RepositoryTreeNode,
  nodes: readonly RepositoryTreeNode[],
): RepositoryTreeNode | undefined {
  if (node.entry.containsSession) return undefined
  const segments = pathSegments(node.entry.relativePath)
  let parent: RepositoryTreeNode | undefined
  let parentDepth = 0
  for (const candidate of nodes) {
    if (candidate === node) continue
    if (candidate.entry.containsSession) {
      if (parent === undefined) parent = candidate
      continue
    }
    const candidateSegments = pathSegments(candidate.entry.relativePath)
    if (!isPathAncestor(candidateSegments, segments)) continue
    if (parent === undefined || candidateSegments.length > parentDepth) {
      parent = candidate
      parentDepth = candidateSegments.length
    }
  }
  return parent
}

/**
 * Build the visible Repositories display tree. Top-level and sibling
 * repositories keep their input order, while every nested repository follows
 * its nearest enclosing repository before moving to the next sibling.
 * Descendants of a repository named by `options.collapsed` stay out of the
 * result, while the collapsed repository itself keeps its row.
 * @param entries - discovered repositories in display order.
 * @param options - collapse state and other display options.
 * @returns one row per repository, in depth-first display order.
 */
export function buildRepositoryTree(
  entries: readonly RepositoryEntry[],
  options: RepositoryTreeOptions = {},
): RepositoryTreeRow[] {
  const nodes: RepositoryTreeNode[] = entries.map((entry) => ({ entry, children: [] }))
  const roots: RepositoryTreeNode[] = []
  for (const node of nodes) {
    const parent = parentOf(node, nodes)
    if (parent === undefined) roots.push(node)
    else parent.children.push(node)
  }
  const rows: RepositoryTreeRow[] = []
  const append = (node: RepositoryTreeNode, depth: number): void => {
    const hasChildren = node.children.length > 0
    const collapsed = hasChildren && options.collapsed?.has(node.entry.repoId) === true
    rows.push({ entry: node.entry, depth, hasChildren, collapsed })
    if (collapsed) return
    for (const child of node.children) append(child, depth + 1)
  }
  for (const root of roots) append(root, 0)
  return rows
}
