import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  indentForLevel,
  indentForRow,
  LEVEL_INDENT,
  ROW_EXTRA_INDENT,
  repositoryNestingInset,
  workspaceGroupLevel,
} from '../src/client/panel/indent.ts'

describe('shared panel indentation hierarchy', () => {
  it('adds one inset step per nesting level', () => {
    assert.equal(indentForLevel(0), 0)
    assert.equal(indentForLevel(1), LEVEL_INDENT)
    assert.equal(indentForLevel(2), LEVEL_INDENT * 2)
    assert.equal(indentForLevel(3), LEVEL_INDENT * 3)
  })

  it('adds a repository level only when several repositories are selected', () => {
    assert.equal(workspaceGroupLevel(false), 1)
    assert.equal(workspaceGroupLevel(true), 2)
  })

  it('indents rows below their group by a smaller step', () => {
    for (const level of [1, 2, 3]) {
      const rowInset = indentForRow(level)
      const groupInset = indentForLevel(level)
      assert.equal(rowInset - groupInset, ROW_EXTRA_INDENT)
      assert.ok(ROW_EXTRA_INDENT < LEVEL_INDENT)
      assert.ok(rowInset > groupInset)
    }
    assert.ok(indentForRow(2) > indentForRow(1))
    assert.ok(indentForRow(3) > indentForRow(2))
  })

  it('places child repositories at the file-row step below their parent', () => {
    assert.equal(repositoryNestingInset(0), 0)
    assert.equal(repositoryNestingInset(1), ROW_EXTRA_INDENT)
    assert.equal(repositoryNestingInset(2) - repositoryNestingInset(1), LEVEL_INDENT)
    assert.equal(repositoryNestingInset(3) - repositoryNestingInset(2), LEVEL_INDENT)
    assert.ok(repositoryNestingInset(1) < LEVEL_INDENT)
  })
})
