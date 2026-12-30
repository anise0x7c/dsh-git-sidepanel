import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  COLLAPSED_SECTION_HEIGHT,
  DEFAULT_SPLIT_RATIO,
  panelFoldState,
  splitSizing,
} from '../src/client/panel/split.ts'

describe('split pane folding', () => {
  it('keeps both panes at the ratio when neither section is collapsed', () => {
    const sizing = splitSizing({
      ratio: DEFAULT_SPLIT_RATIO,
      workspaceCollapsed: false,
      graphCollapsed: false,
    })
    assert.deepEqual(sizing.workspace, { flex: '0 0 50%' })
    assert.deepEqual(sizing.graph, { flex: '1 1 0px' })
    assert.equal(sizing.dividerEnabled, true)
    assert.equal(sizing.workspaceFolded, false)
  })

  it('folds the Workspace pane only when its own section is collapsed', () => {
    const sizing = splitSizing({
      ratio: DEFAULT_SPLIT_RATIO,
      workspaceCollapsed: true,
      graphCollapsed: false,
    })
    assert.deepEqual(sizing.workspace, { flex: `0 0 ${COLLAPSED_SECTION_HEIGHT}px` })
    assert.deepEqual(sizing.graph, { flex: '1 1 0px' })
    assert.equal(sizing.dividerEnabled, false)
    assert.equal(sizing.workspaceFolded, true)
  })

  it('folds the graph pane to its header and lets the Workspace pane fill', () => {
    const sizing = splitSizing({
      ratio: 0.25,
      workspaceCollapsed: false,
      graphCollapsed: true,
    })
    assert.deepEqual(sizing.workspace, { flex: '1 1 25%' })
    assert.deepEqual(sizing.graph, { flex: `0 0 ${COLLAPSED_SECTION_HEIGHT}px` })
    assert.equal(sizing.dividerEnabled, false)
    assert.equal(sizing.workspaceFolded, false)
  })

  it('keeps the Workspace pane when only its change groups are collapsed', () => {
    const fold = panelFoldState({
      workspace: true,
      graph: true,
      merge: false,
      staged: false,
      changes: false,
    })
    assert.equal(fold.workspaceCollapsed, false)
    assert.equal(fold.workspaceRetainBody, false)
    assert.equal(fold.graphCollapsed, false)
  })

  it('folds and retains the Workspace body for its own collapse only', () => {
    const fold = panelFoldState({ workspace: false, graph: true, changes: true })
    assert.equal(fold.workspaceCollapsed, true)
    assert.equal(fold.workspaceRetainBody, true)
    assert.equal(fold.graphCollapsed, false)
  })
})
