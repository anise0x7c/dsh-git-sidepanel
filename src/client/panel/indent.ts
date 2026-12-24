/**
 * Horizontal nesting shared by the panel's tree-like sections: the Workspace
 * change tree and the Repositories partition. A section header sits at the
 * pane's base inset; every nesting level — repository, section header, file
 * row or folder — adds the same step.
 */

/** Pixels every nesting level adds to a header, file row or folder. */
export const INDENT_STEP = 10

/** Shared left inset of compact rows before their nesting inset. */
export const ROW_BASE_INSET = 6

/** Horizontal inset a section header adds before its nesting indent. */
export const SECTION_HEADER_BASE_INSET = 8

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
  return level * INDENT_STEP
}

/**
 * Extra left inset of a row below its grouping level.
 * @param level - nesting level of the group containing the row.
 * @returns pixels added to the shared row base inset.
 */
export function indentForRow(level: number): number {
  return indentForLevel(level + 1) + SECTION_HEADER_BASE_INSET - ROW_BASE_INSET
}

/**
 * Extra left inset of a nested repository row below the top-level repository
 * row. Every descendant depth adds one shared nesting step.
 * @param depth - zero-based nesting depth in the repository tree.
 * @returns pixels added to the top-level repository row's nesting inset.
 */
export function repositoryNestingInset(depth: number): number {
  return indentForLevel(depth)
}

/**
 * Left padding of one repository row, including its leading disclosure slot.
 * A top-level repository starts at the level-one header inset so its
 * disclosure control lines up with a Workspace change-group header.
 * @param depth - zero-based nesting depth in the repository tree.
 * @returns pixels added to the row's left padding.
 */
export function repositoryRowInset(depth: number): number {
  return SECTION_HEADER_BASE_INSET + indentForLevel(depth + 1)
}

/**
 * Horizontal offsets of the indentation guide lines for one repository row,
 * outermost first. Guide lines align with each enclosing repository's
 * disclosure chevron; rows directly under a section title have no ancestor
 * line.
 * @param depth - zero-based nesting depth in the repository tree.
 * @returns guide line offsets relative to the row's left edge.
 */
export function repositoryGuideColumns(depth: number): number[] {
  const columns: number[] = []
  for (let ancestor = 0; ancestor < depth; ancestor += 1) {
    columns.push(repositoryRowInset(ancestor))
  }
  return columns
}

/**
 * Horizontal offsets of the indentation guide lines for one section header,
 * outermost first. A header directly below a section title has no ancestor
 * line; the last offset marks the header's current nesting level.
 * @param level - zero-based nesting level of the section header.
 * @returns guide line offsets relative to the header's left edge.
 */
export function sectionGuideColumns(level: number): number[] {
  const columns: number[] = []
  for (let ancestor = 1; ancestor < level; ancestor += 1) {
    columns.push(SECTION_HEADER_BASE_INSET + indentForLevel(ancestor))
  }
  return columns
}

/**
 * Horizontal offsets of the indentation guide lines for one file or folder
 * row, outermost first. The last offset is the row's current nesting level;
 * rows directly under a section title have no ancestor line.
 * @param level - nesting level of the change group or enclosing hierarchy; zero
 * for a folder tree without enclosing groups.
 * @param depth - zero-based folder depth in the file tree.
 * @returns guide line offsets relative to the row's left edge.
 */
export function rowGuideColumns(level: number, depth: number): number[] {
  const columns: number[] = []
  for (let ancestor = 1; ancestor <= level; ancestor += 1) {
    columns.push(SECTION_HEADER_BASE_INSET + indentForLevel(ancestor))
  }
  const base = ROW_BASE_INSET + (level === 0 ? 0 : indentForRow(level))
  for (let ancestor = 0; ancestor < depth; ancestor += 1) {
    columns.push(base + ancestor * INDENT_STEP)
  }
  return columns
}

/**
 * Resolve the current-level highlight of one hovered row. The row's current
 * level is its deepest ancestor column; rows directly below a title have no
 * current level line to highlight.
 * @param columns - ancestor guide columns of the hovered row.
 * @returns the current-level highlight column, or null when the row has none.
 */
export function guideCurrentColumn(columns: readonly number[]): number | null {
  return columns.length === 0 ? null : (columns[columns.length - 1] ?? null)
}

/** Column and scope of the current nesting level for one hovered row. */
export interface IndentGuideHighlight {
  /** Current nesting level column, or null when the current level has no line. */
  readonly current: number | null
  /** Owner of the current level's guide line, or null without a current level. */
  readonly scope: string | null
}

/**
 * Resolve the highlighted guide segment of one hovered row. The highlight is
 * limited to the deepest ancestor column's own scope, so sibling folders or
 * change groups on the same column stay unhighlighted.
 * @param columns - ancestor guide columns of the hovered row.
 * @param scopes - owning scope key for each ancestor guide column.
 * @returns the current-level column and its scope key.
 */
export function guideHighlight(
  columns: readonly number[],
  scopes: readonly string[],
): IndentGuideHighlight {
  const current = guideCurrentColumn(columns)
  if (current === null) return { current: null, scope: null }
  return { current, scope: scopes[columns.length - 1] ?? null }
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
