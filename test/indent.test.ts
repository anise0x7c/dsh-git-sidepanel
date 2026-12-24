import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  guideCurrentColumn,
  guideHighlight,
  INDENT_STEP,
  indentForLevel,
  indentForRow,
  ROW_BASE_INSET,
  repositoryGuideColumns,
  repositoryNestingInset,
  repositoryRowInset,
  rowGuideColumns,
  SECTION_HEADER_BASE_INSET,
  sectionGuideColumns,
  workspaceGroupLevel,
} from '../src/client/panel/indent.ts'

describe('shared panel indentation hierarchy', () => {
  it('adds one inset step per nesting level', () => {
    assert.equal(indentForLevel(0), 0)
    assert.equal(INDENT_STEP, 10)
    assert.equal(indentForLevel(1), INDENT_STEP)
    assert.equal(indentForLevel(2), INDENT_STEP * 2)
    assert.equal(indentForLevel(3), INDENT_STEP * 3)
  })

  it('adds a repository level only when several repositories are selected', () => {
    assert.equal(workspaceGroupLevel(false), 1)
    assert.equal(workspaceGroupLevel(true), 2)
  })

  it('indents file rows below their group by the same step as headers', () => {
    for (const level of [1, 2, 3]) {
      const rowContent = ROW_BASE_INSET + indentForRow(level)
      const headerContent = SECTION_HEADER_BASE_INSET + indentForLevel(level)
      assert.equal(rowContent - headerContent, INDENT_STEP)
    }
    assert.equal(indentForRow(2) - indentForRow(1), INDENT_STEP)
    assert.equal(indentForRow(3) - indentForRow(2), INDENT_STEP)
    assert.ok(indentForRow(2) > indentForRow(1))
    assert.ok(indentForRow(3) > indentForRow(2))
  })

  it('indents each child repository by the same step below its parent', () => {
    assert.equal(repositoryNestingInset(0), 0)
    assert.equal(repositoryNestingInset(1), INDENT_STEP)
    assert.equal(repositoryNestingInset(2) - repositoryNestingInset(1), INDENT_STEP)
    assert.equal(repositoryNestingInset(3) - repositoryNestingInset(2), INDENT_STEP)
  })

  it('starts a repository row at the level-one header inset', () => {
    assert.equal(repositoryRowInset(0), SECTION_HEADER_BASE_INSET + indentForLevel(1))
    assert.equal(repositoryRowInset(1) - repositoryRowInset(0), INDENT_STEP)
    assert.equal(repositoryRowInset(2) - repositoryRowInset(1), INDENT_STEP)
    assert.equal(repositoryRowInset(0), SECTION_HEADER_BASE_INSET + INDENT_STEP)
  })

  it('leaves rows directly under a title without ancestor guides', () => {
    assert.deepEqual(repositoryGuideColumns(0), [])
    assert.deepEqual(sectionGuideColumns(0), [])
    assert.deepEqual(sectionGuideColumns(1), [])
    assert.deepEqual(rowGuideColumns(0, 0), [])
    assert.deepEqual(rowGuideColumns(1, 0), [SECTION_HEADER_BASE_INSET + INDENT_STEP])
  })

  it('lists every ancestor column of a repository row, outermost first', () => {
    assert.deepEqual(repositoryGuideColumns(1), [repositoryRowInset(0)])
    assert.deepEqual(repositoryGuideColumns(2), [repositoryRowInset(0), repositoryRowInset(1)])
    assert.deepEqual(repositoryGuideColumns(3), [
      repositoryRowInset(0),
      repositoryRowInset(1),
      repositoryRowInset(2),
    ])
  })

  it('lists enclosing headers and folders for a file row', () => {
    const levelOneHeader = SECTION_HEADER_BASE_INSET + INDENT_STEP
    const levelTwoHeader = SECTION_HEADER_BASE_INSET + INDENT_STEP * 2
    const singleFileBase = ROW_BASE_INSET + indentForRow(1)
    assert.deepEqual(sectionGuideColumns(2), [levelOneHeader])
    assert.deepEqual(rowGuideColumns(1, 0), [levelOneHeader])
    assert.deepEqual(rowGuideColumns(1, 1), [levelOneHeader, singleFileBase])
    assert.deepEqual(rowGuideColumns(1, 2), [
      levelOneHeader,
      singleFileBase,
      singleFileBase + INDENT_STEP,
    ])
    assert.deepEqual(rowGuideColumns(2, 0), [levelOneHeader, levelTwoHeader])
    const multiFileBase = ROW_BASE_INSET + indentForRow(2)
    assert.deepEqual(rowGuideColumns(2, 1), [levelOneHeader, levelTwoHeader, multiFileBase])
    assert.deepEqual(rowGuideColumns(0, 1), [ROW_BASE_INSET])
    assert.deepEqual(rowGuideColumns(0, 2), [ROW_BASE_INSET, ROW_BASE_INSET + INDENT_STEP])
  })

  it('highlights the deepest ancestor column of the hovered row', () => {
    assert.equal(guideCurrentColumn([]), null)
    assert.equal(guideCurrentColumn([20]), 20)
    assert.equal(guideCurrentColumn([20, 24]), 24)
  })

  it('keeps the highlighted guide inside the current level scope', () => {
    assert.deepEqual(guideHighlight([], []), { current: null, scope: null })
    assert.deepEqual(guideHighlight([20], ['folder:docs']), {
      current: 20,
      scope: 'folder:docs',
    })
    assert.deepEqual(guideHighlight([20, 30], ['section:staged', 'folder:docs']), {
      current: 30,
      scope: 'folder:docs',
    })
    assert.deepEqual(guideHighlight([20], []), { current: 20, scope: null })
  })
})
