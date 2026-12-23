/**
 * Horizontal nesting of the Workspace change tree. The Workspace header sits
 * at the pane's base inset; every header level adds one shared step, while a
 * file row sits below its group by a smaller step.
 */

/** Pixels one header level adds to the Workspace's base inset. */
export const WORKSPACE_LEVEL_INDENT = 12

/** Extra pixels a file row adds beyond its change-group header. */
export const WORKSPACE_FILE_INDENT = 6

/** Header levels used by the Workspace hierarchy. */
export type WorkspaceLevel = 0 | 1 | 2

/** Header levels a change group can sit at inside the Workspace. */
export type WorkspaceGroupLevel = 1 | 2

/**
 * Extra left inset of a Workspace header at one nesting level.
 * @param level - zero-based Workspace nesting level.
 * @returns pixels added to the section header's base inset.
 */
export function workspaceIndent(level: WorkspaceLevel): number {
  return level * WORKSPACE_LEVEL_INDENT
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

/**
 * Extra left inset of a file row below a change group.
 * @param level - Workspace level of the group containing the row.
 * @returns pixels added to the shared file row's base inset.
 */
export function workspaceFileIndent(level: WorkspaceGroupLevel): number {
  return workspaceIndent(level) + WORKSPACE_FILE_INDENT
}
