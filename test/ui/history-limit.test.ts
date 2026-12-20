/**
 * Bounded history rendering: the client stops appending at the reported total
 * limit, shows why older history is absent, and deduplicates rows when a page
 * overlaps already loaded commits without reordering them.
 */

import assert from 'node:assert/strict'
import { afterEach, test } from 'node:test'
import type { HistoryResult } from '../../src/shared/git.ts'
import type { TestElement } from '../support/types.ts'
import {
  buttonByText,
  disposeUiLifetimes,
  elementText,
  hasClass,
  loadUiPanel,
  mountGit,
} from '../support/ui-panel.ts'

afterEach(disposeUiLifetimes)

await loadUiPanel()

const OID = (character: string): string => character.repeat(40)

function commit(
  character: string,
  parents: string[],
  subject: string,
): HistoryResult['commits'][number] {
  return {
    oid: OID(character),
    shortOid: character.repeat(7),
    author: 'Ann',
    authoredAt: 1_700_000_000,
    refs: '',
    parents,
    subject,
  }
}

const references: HistoryResult['references'] = {
  current: { id: 'refs/heads/main', name: 'main', revision: OID('e') },
  remote: null,
  base: null,
}

function graphSubjects(mounted: Awaited<ReturnType<typeof mountGit>>): string[] {
  return mounted.harness
    .findAll((element) => hasClass(element, 'dshgg-graphSubject'))
    .map((element) => elementText(element))
}

function graphPane(mounted: Awaited<ReturnType<typeof mountGit>>): TestElement {
  const [element] = mounted.harness.findAll((candidate) =>
    String(candidate.props?.className ?? '').includes('dshgg-paneBottom'),
  )
  assert.ok(element, 'no graph pane rendered')
  return element
}

test('the client stops appending at the reported history limit and renders the cap note', async () => {
  const first: HistoryResult = {
    commits: [commit('d', [OID('c')], 'Newest'), commit('c', [OID('b')], 'Second')],
    hasMore: true,
    references,
    truncated: false,
    limit: 3,
  }
  const second: HistoryResult = {
    commits: [commit('b', [OID('a')], 'Third'), commit('a', [], 'Fourth')],
    hasMore: false,
    references,
    truncated: false,
    limit: 3,
  }
  const mounted = await mountGit({ historyPages: [first, second] })
  assert.equal(graphSubjects(mounted).length, 2)
  mounted.harness.click(buttonByText(mounted.harness, 'graph.loadMore'))
  await mounted.harness.flush()
  assert.deepEqual(graphSubjects(mounted), ['Newest', 'Second', 'Third'])
  const text = mounted.harness.text()
  assert.match(text, /graph\.limitReached/)
  assert.equal(
    mounted.harness.findAll(
      (element) => element.type === 'button' && elementText(element) === 'graph.loadMore',
    ).length,
    0,
    'the capped history offers no further page',
  )
  const historyCalls = mounted.calls.filter((request) => request.op === 'history')
  assert.equal(historyCalls.length, 2)
  assert.equal(historyCalls[1]?.offset, 2)
  mounted.harness.scroll(graphPane(mounted), {
    scrollTop: 580,
    clientHeight: 400,
    scrollHeight: 1000,
  })
  await mounted.harness.flush()
  assert.equal(
    mounted.calls.filter((request) => request.op === 'history').length,
    2,
    'scrolling past the cap never asks for another page',
  )
  await mounted.harness.dispose()
})

test('overlapping page rows are deduplicated while the loaded order stays intact', async () => {
  const first: HistoryResult = {
    commits: [commit('d', [OID('c')], 'Newest'), commit('c', [OID('b')], 'Second')],
    hasMore: true,
    references,
    truncated: false,
    limit: 10,
  }
  const second: HistoryResult = {
    commits: [commit('c', [OID('b')], 'Second'), commit('b', [OID('a')], 'Third')],
    hasMore: false,
    references,
    truncated: false,
    limit: 10,
  }
  const mounted = await mountGit({ historyPages: [first, second] })
  mounted.harness.click(buttonByText(mounted.harness, 'graph.loadMore'))
  await mounted.harness.flush()
  const rows = mounted.harness.findAll((element) => hasClass(element, 'dshgg-graphRow'))
  assert.equal(rows.length, 3)
  assert.deepEqual(graphSubjects(mounted), ['Newest', 'Second', 'Third'])
  const call = mounted.calls.filter((request) => request.op === 'history')[1]
  assert.equal(call?.offset, 2, 'the offset advances by the page rows the Host returned')
  await mounted.harness.dispose()
})

test('a truncated first page renders the cap note and offers no load-more control', async () => {
  const history: HistoryResult = {
    commits: [commit('d', [OID('c')], 'Newest'), commit('c', [], 'Second')],
    hasMore: false,
    references,
    truncated: true,
    limit: 2,
  }
  const mounted = await mountGit({ history })
  assert.equal(graphSubjects(mounted).length, 2)
  assert.match(mounted.harness.text(), /graph\.limitReached/)
  assert.equal(
    mounted.harness.findAll(
      (element) => element.type === 'button' && elementText(element) === 'graph.loadMore',
    ).length,
    0,
  )
  assert.equal(mounted.calls.filter((request) => request.op === 'history').length, 1)
  await mounted.harness.dispose()
})
