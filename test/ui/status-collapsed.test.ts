/**
 * Collapsed untracked-directory status rows: the Workspace explains why the
 * list is collapsed, the row renders as a folder, and activating it does not
 * open a single-file diff.
 */

import assert from 'node:assert/strict'
import { afterEach, test } from 'node:test'
import { createStatus } from '../support/fixtures.ts'
import {
  disposeUiLifetimes,
  fileOpenButton,
  hasClass,
  loadUiPanel,
  mountGit,
} from '../support/ui-panel.ts'

afterEach(disposeUiLifetimes)

await loadUiPanel()

test('a collapsed untracked listing is explained and its directory row stays safe', async () => {
  const status = {
    ...createStatus({
      files: [
        {
          kind: 'ordinary',
          x: '.',
          y: 'M',
          path: 'app.txt',
          conflict: false,
          untracked: false,
        },
        {
          kind: 'untracked',
          x: '?',
          y: '?',
          path: 'batch',
          conflict: false,
          untracked: true,
          untrackedDirectory: true,
        },
      ],
    }),
    untrackedCollapsed: true,
  }
  const mounted = await mountGit({ status })
  assert.match(mounted.harness.text(), /workspace\.untrackedCollapsed/)
  const [row] = mounted.harness.findAll(
    (element) => hasClass(element, 'dshgg-fileRow') && element.props.title === 'batch',
  )
  assert.ok(row, 'the collapsed directory row is rendered')
  assert.match(mounted.harness.text(), /batch\//)
  const open = fileOpenButton(row)
  assert.equal(open.props['aria-label'], 'status.untracked batch/')
  assert.equal(row.props.role, undefined)
  mounted.harness.click(open)
  await mounted.harness.flush()
  assert.equal(mounted.openedTabs.length, 0, 'a collapsed directory has no single-file diff')
  await mounted.harness.dispose()
})
