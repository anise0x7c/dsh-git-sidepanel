import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  COLLAPSED_SECTION_HEIGHT,
  collapsedSectionHeight,
  SECTION_GAP,
  SECTION_HEADER_HEIGHT,
  workspaceHeadersHeight,
} from '../src/client/panel/split.ts'

describe('split fold geometry', () => {
  it('counts collapsed nested groups without adding section padding', () => {
    assert.equal(collapsedSectionHeight(1), SECTION_HEADER_HEIGHT)
    assert.equal(collapsedSectionHeight(3), 3 * SECTION_HEADER_HEIGHT + 2 * SECTION_GAP)
    assert.equal(collapsedSectionHeight(0), 0)
    assert.equal(workspaceHeadersHeight(3), COLLAPSED_SECTION_HEIGHT + collapsedSectionHeight(3))
  })
})
