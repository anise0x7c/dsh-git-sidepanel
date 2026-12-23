/**
 * Horizontal nesting shared by the panel's tree-like sections: the Workspace
 * change tree and the Repositories partition. A section header sits at the
 * pane's base inset; every nesting level adds one shared step, while a row
 * below its group adds a smaller extra step.
 */

/** Pixels one nesting level adds to a section header or row. */
export const LEVEL_INDENT = 12

/** Extra pixels a row adds beyond the level that contains it. */
export const ROW_EXTRA_INDENT = 6

/** Header levels used by the Workspace hierarchy. */
export type WorkspaceLevel = 0 | 1 | 2

/** Header levels a change group can sit at inside the Workspace. */
export type WorkspaceGroupLevel = 1 | 2

/**
 * Extra left inset at one nesting level.
 * @param level - zero-based nesting level.
 * @returns pixels added to the section header or row base inset.
 */
export function indentForLevel(level: number): number {
  return level * LEVEL_INDENT
}

/**
 * Extra left inset of a row below its grouping level.
 * @param level - nesting level of the group containing the row.
 * @returns pixels added to the shared row base inset.
 */
export function indentForRow(level: number): number {
  return indentForLevel(level) + ROW_EXTRA_INDENT
}

/**
 * Extra left inset of a nested repository row below the top-level repository
 * row. Direct children sit at the file-row step below their parent, while
 * deeper descendants add one header step per level.
 * @param depth - zero-based nesting depth in the repository tree.
 * @returns pixels added to the top-level repository row's nesting inset.
 */
export function repositoryNestingInset(depth: number): number {
  return depth === 0 ? 0 : indentForRow(depth) - indentForLevel(1)
}

/**
 * Change-group nesting level for the selected repository count. A single
 * repository group sits directly below Workspace; several repositories add the
 * repository header as one level between Workspace and each group.
 * @param multipleRepositories - whether several repositories share the Workspace.
 * @returns the change groups' Workspace level.
 */
export function workspaceGroupLevel(multipleRepositories: boolean): WorkspaceGroupLevel {
  return multipleRepositories ? 2 : 1
}
