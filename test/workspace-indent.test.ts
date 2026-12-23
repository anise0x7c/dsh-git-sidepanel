import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  WORKSPACE_FILE_INDENT,
  WORKSPACE_LEVEL_INDENT,
  workspaceFileIndent,
  workspaceGroupLevel,
  workspaceIndent,
} from '../src/client/panel/workspace-indent.ts'

describe('workspace indentation hierarchy', () => {
  it('adds one header inset per nesting level', () => {
    assert.equal(workspaceIndent(0), 0)
    assert.equal(workspaceIndent(1), WORKSPACE_LEVEL_INDENT)
    assert.equal(workspaceIndent(2), WORKSPACE_LEVEL_INDENT * 2)
  })

  it('adds a repository level only when several repositories are selected', () => {
    assert.equal(workspaceGroupLevel(false), 1)
    assert.equal(workspaceGroupLevel(true), 2)
  })

  it('indents file rows below their group by a smaller step', () => {
    for (const level of [1, 2] as const) {
      const fileInset = workspaceFileIndent(level)
      const groupInset = workspaceIndent(level)
      assert.equal(fileInset - groupInset, WORKSPACE_FILE_INDENT)
      assert.ok(WORKSPACE_FILE_INDENT < WORKSPACE_LEVEL_INDENT)
      assert.ok(fileInset > groupInset)
    }
    assert.ok(workspaceFileIndent(2) > workspaceFileIndent(1))
  })
})
