/**
 * Git output card: opening it from the toolbar, rendering Host entries,
 * clearing, live polling and dismissal.
 *
 * Mounts the built bundle over the shared real ReactDOM/DOM harness; see
 * `support/ui-panel.ts` for the fixture.
 */

import assert from 'node:assert/strict'
import { afterEach, test } from 'node:test'
import { formatLogTimestamp } from '../../src/client/git/format.ts'
import { COMMIT_OUTPUT, OUTPUT, PLUGIN_OUTPUT } from '../support/fixtures.ts'
import type { TestElement } from '../support/types.ts'
import type { MountOptions } from '../support/ui-panel.ts'
import {
  buttonByLabel,
  buttonContaining,
  collectElements,
  deferred,
  disposeUiLifetimes,
  elementText,
  escapeKeydown,
  finishMotion,
  hasClass,
  loadUiPanel,
  mountGit,
  opCount,
  openCommitDetails,
  openCommitOutput,
  openOutput,
  openPluginOutput,
  openToolbarMenu,
  outputCard,
  outputLines,
  toolbarButton,
} from '../support/ui-panel.ts'

afterEach(disposeUiLifetimes)

await loadUiPanel()

test('Show Output opens the card with timestamped Git entries', async () => {
  const mounted = await mountGit()
  await openToolbarMenu(mounted)
  const items = mounted.harness.findAll((element) => hasClass(element, 'dshgg-menuItem'))
  const showOutput = items.find((item) => elementText(item) === 'menu.showOutput')
  assert.ok(showOutput, 'the SCM menu ends with Show Output')
  mounted.harness.click(showOutput)
  await mounted.harness.flush()

  assert.equal(
    toolbarButton(mounted, 'menu.more').props['aria-expanded'],
    false,
    'choosing Show Output closes the toolbar menu',
  )
  assert.ok(
    mounted.calls.some((call) => call.op === 'output'),
    'opening the card reads the Host channel',
  )
  const card = outputCard(mounted.harness)
  assert.match(elementText(card), /output\.title/)
  const rows = outputLines(mounted.harness)
  assert.equal(rows.length, OUTPUT.entries.length)
  const first = OUTPUT.entries[0]
  assert.ok(first, 'the fixture carries a first entry')
  assert.equal(
    elementText(rows[0]),
    `${formatLogTimestamp(first.at)} [info] [model] Initial repository scan started`,
  )
  assert.equal(rows[2]?.props['data-level'], 'warning', 'a failed command keeps its warning level')
  assert.match(elementText(rows[2]), /git fetch/)
  await mounted.harness.dispose()
})

test('the AI commit tab reads the commit channel with its own rows', async () => {
  const mounted = await mountGit()
  await openCommitOutput(mounted)

  assert.ok(
    mounted.calls.some((call) => call.op === 'output' && call.channel === 'commit'),
    'opening the card reads the commit channel',
  )
  const card = outputCard(mounted.harness)
  assert.match(elementText(card), /output\.title/)
  const tabs = mounted.harness.findAll((element) => hasClass(element, 'dshgg-outputTab'))
  assert.equal(tabs.length, 3, 'the card offers every channel')
  assert.equal(tabs[0]?.props['aria-pressed'], false)
  assert.equal(tabs[1]?.props['aria-pressed'], true)
  assert.equal(tabs[2]?.props['aria-pressed'], false)
  const rows = outputLines(mounted.harness)
  assert.equal(rows.length, COMMIT_OUTPUT.entries.length)
  assert.match(elementText(rows[0]), /Commit message generation requested/)
  assert.match(elementText(rows.at(-1)), /Commit message generated/)
  await mounted.harness.dispose()
})

test('the AI commit card has its own empty state before the first generation', async () => {
  const mounted = await mountGit({
    commitOutput: { entries: [], cursor: 0, truncated: false },
  })
  await openCommitOutput(mounted)
  const card = outputCard(mounted.harness)
  assert.match(elementText(card), /output\.commitEmpty/)
  assert.doesNotMatch(elementText(card), /output\.empty/)
  await mounted.harness.dispose()
})

test('the plugin tab reads the plugin channel and keeps its own rows', async () => {
  const mounted = await mountGit()
  await openPluginOutput(mounted)

  assert.ok(
    mounted.calls.some((call) => call.op === 'output' && call.channel === 'plugin'),
    'opening the tab reads the plugin channel',
  )
  const tabs = mounted.harness.findAll((element) => hasClass(element, 'dshgg-outputTab'))
  assert.equal(tabs[2]?.props['aria-pressed'], true)
  const rows = outputLines(mounted.harness)
  assert.equal(rows.length, PLUGIN_OUTPUT.entries.length)
  assert.equal(rows[0]?.props['data-level'], 'warning')
  assert.match(elementText(rows[0]), /\[trust\] origin/)
  assert.equal(rows[1]?.props['data-level'], 'error')
  assert.match(elementText(rows[1]), /\[dispatch\]/)

  mounted.harness.click(buttonByLabel(mounted.harness, 'output.clear'))
  await mounted.harness.flush()
  assert.ok(
    mounted.calls.some((call) => call.op === 'clear-output' && call.channel === 'plugin'),
    'Clear names the plugin channel',
  )
  assert.equal(outputLines(mounted.harness).length, 0)
  assert.match(elementText(outputCard(mounted.harness)), /output\.pluginEmpty/)

  mounted.harness.click(buttonContaining(mounted.harness, 'output.tabGit'))
  await mounted.harness.flush()
  assert.equal(
    outputLines(mounted.harness).length,
    OUTPUT.entries.length,
    'clearing the plugin log leaves the Git channel intact',
  )
  await mounted.harness.dispose()
})

test('the plugin card has its own empty state before the first failure', async () => {
  const mounted = await mountGit({
    pluginOutput: { entries: [], cursor: 0, truncated: false },
  })
  await openPluginOutput(mounted)
  const card = outputCard(mounted.harness)
  assert.match(elementText(card), /output\.pluginEmpty/)
  assert.doesNotMatch(elementText(card), /output\.empty/)
  assert.doesNotMatch(elementText(card), /output\.commitEmpty/)
  await mounted.harness.dispose()
})

test('reopening the card keeps the last viewed tab', async () => {
  const mounted = await mountGit()
  await openCommitOutput(mounted)
  mounted.harness.click(buttonByLabel(mounted.harness, 'output.back'))
  await mounted.harness.flush()
  await finishMotion(mounted.harness)
  await openOutput(mounted)
  const tabs = mounted.harness.findAll((element) => hasClass(element, 'dshgg-outputTab'))
  assert.equal(tabs[1]?.props['aria-pressed'], true, 'the AI Commit tab is still selected')
  assert.match(
    elementText(outputLines(mounted.harness)[0] ?? outputCard(mounted.harness)),
    /Commit message generation requested/,
  )
  await mounted.harness.dispose()
})

test('the output card switches channels and clears them independently', async () => {
  const mounted = await mountGit()
  await openOutput(mounted)
  assert.ok(outputLines(mounted.harness).length > 0)
  mounted.harness.click(buttonContaining(mounted.harness, 'output.tabCommit'))
  await mounted.harness.flush()
  const tabs = (): TestElement[] =>
    mounted.harness.findAll((element) => hasClass(element, 'dshgg-outputTab'))
  assert.equal(tabs()[1]?.props['aria-pressed'], true)
  assert.equal(
    outputLines(mounted.harness).length,
    COMMIT_OUTPUT.entries.length,
    'the commit rows replace the Git rows in the same card',
  )
  assert.equal(
    mounted.harness.findAll((element) => hasClass(element, 'dshgg-outputView')).length,
    1,
    'the card stays mounted while the channel changes',
  )

  mounted.harness.click(buttonByLabel(mounted.harness, 'output.clear'))
  await mounted.harness.flush()
  assert.ok(
    mounted.calls.some((call) => call.op === 'clear-output' && call.channel === 'commit'),
    'Clear names the commit channel',
  )
  assert.equal(outputLines(mounted.harness).length, 0)

  mounted.harness.click(buttonContaining(mounted.harness, 'output.tabGit'))
  await mounted.harness.flush()
  assert.equal(tabs()[0]?.props['aria-pressed'], true)
  assert.equal(
    outputLines(mounted.harness).length,
    OUTPUT.entries.length,
    'clearing the AI commit log leaves the Git channel intact',
  )
  await mounted.harness.dispose()
})

test('Clear removes the Session output and leaves the card open', async () => {
  const mounted = await mountGit()
  await openOutput(mounted)
  assert.ok(outputLines(mounted.harness).length > 0)
  mounted.harness.click(buttonByLabel(mounted.harness, 'output.clear'))
  await mounted.harness.flush()
  assert.equal(
    mounted.calls.filter((call) => call.op === 'clear-output').length,
    1,
    'Clear asks the Host to remove the Session entries',
  )
  assert.equal(outputLines(mounted.harness).length, 0)
  assert.match(elementText(outputCard(mounted.harness)), /output\.empty/)
  await mounted.harness.dispose()
})

test('the open card polls for entries written after its first read', async () => {
  const output = { ...OUTPUT, entries: [...OUTPUT.entries] }
  const mounted = await mountGit({ output })
  await openOutput(mounted)
  const reads = mounted.calls.filter((call) => call.op === 'output').length
  const lines = outputLines(mounted.harness).length
  output.entries.push({
    seq: 4,
    at: Date.now(),
    level: 'info',
    scope: 'git',
    message: '> git fetch [18ms]',
  })
  mounted.harness.runIntervals()
  await mounted.harness.flush()
  assert.ok(
    mounted.calls.filter((call) => call.op === 'output').length > reads,
    'the card keeps reading while it is open',
  )
  assert.equal(
    outputLines(mounted.harness).length,
    lines + 1,
    'the new command is appended to the card',
  )
  assert.match(elementText(outputLines(mounted.harness).at(-1)), /git fetch/)
  await mounted.harness.dispose()
})

test('a background poll does not replace an empty channel with the loading note', async () => {
  const options: MountOptions = { output: { entries: [], cursor: 0, truncated: false } }
  const mounted = await mountGit(options)
  await openOutput(mounted)
  const card = (): string => elementText(outputCard(mounted.harness))
  assert.match(card(), /output\.empty/)

  const gate = deferred()
  options.pending = { op: 'output', until: gate.promise }
  mounted.harness.runIntervals()
  await mounted.harness.flush()
  assert.match(card(), /output\.empty/, 'the empty note stays while the poll is in flight')
  assert.doesNotMatch(card(), /output\.loading/)

  gate.release()
  await mounted.harness.flush()
  assert.match(card(), /output\.empty/)
  await mounted.harness.dispose()
})

test('only the visible active output channel polls, and the back control stops it', async () => {
  const tab = { visible: true, actions: {} }
  const mounted = await mountGit({ tabInfo: () => ({ tab }) })
  await openOutput(mounted)
  await openPluginOutput(mounted)
  const start = mounted.calls.length
  mounted.harness.runIntervals()
  await mounted.harness.flush()
  assert.deepEqual(
    mounted.calls
      .slice(start)
      .filter((call) => call.op === 'output')
      .map((call) => call.channel),
    ['plugin'],
  )

  tab.visible = false
  await mounted.harness.render()
  const hidden = opCount(mounted, 'output')
  mounted.harness.runIntervals()
  await mounted.harness.flush()
  assert.equal(opCount(mounted, 'output'), hidden)

  tab.visible = true
  await mounted.harness.render()
  await mounted.harness.flush()
  assert.equal(opCount(mounted, 'output'), hidden + 1)
  mounted.harness.click(buttonByLabel(mounted.harness, 'output.back'))
  await mounted.harness.flush()
  const closed = opCount(mounted, 'output')
  mounted.harness.runIntervals()
  await mounted.harness.flush()
  assert.equal(opCount(mounted, 'output'), closed)
})

test('Escape closes the output card, and a menu owns the key first', async () => {
  const mounted = await mountGit()
  await openOutput(mounted)
  await openToolbarMenu(mounted)
  const menuEscape = escapeKeydown()
  await mounted.harness.flush()
  assert.equal(menuEscape.prevented, false, 'the menu does not consume Escape')
  assert.equal(
    toolbarButton(mounted, 'menu.more').props['aria-expanded'],
    false,
    'the toolbar menu closes first',
  )
  assert.ok(
    mounted.harness.findAll((element) => hasClass(element, 'dshgg-outputView')).length === 1,
    'the output card stays open',
  )

  const cardEscape = escapeKeydown()
  await mounted.harness.flush()
  assert.equal(cardEscape.prevented, true, 'the card handles its own Escape')
  const motions = (): TestElement[] =>
    mounted.harness.findAll((element) => hasClass(element, 'dshgg-commitMotion'))
  const [leaving] = motions()
  assert.ok(leaving)
  assert.equal(leaving.props['data-phase'], 'leave')
  assert.equal(
    collectElements(leaving, (element) => hasClass(element, 'dshgg-outputCard')).length,
    1,
    'the exit snapshot keeps the output card layout',
  )
  await finishMotion(mounted.harness)
  assert.equal(motions().length, 0)
  await mounted.harness.dispose()
})

test('opening commit details replaces the output card', async () => {
  const mounted = await mountGit()
  await openCommitDetails(mounted)
  assert.match(mounted.harness.text(), /commitDetails\.files/)
  await openOutput(mounted)
  assert.equal(
    mounted.harness.findAll((element) => hasClass(element, 'dshgg-outputView')).length,
    1,
  )
  assert.equal(
    mounted.harness.findAll((element) => hasClass(element, 'dshgg-commitView')).length,
    0,
    'the commit details card is gone',
  )
  await mounted.harness.dispose()
})

test('opening commit details from the output card replaces it', async () => {
  const mounted = await mountGit()
  await openOutput(mounted)
  await openCommitDetails(mounted)
  assert.equal(
    mounted.harness.findAll((element) => hasClass(element, 'dshgg-outputView')).length,
    0,
    'the output card is gone',
  )
  assert.equal(
    mounted.harness.findAll((element) => hasClass(element, 'dshgg-commitView')).length,
    1,
    'the commit details card shows',
  )
  await mounted.harness.dispose()
})

test('a dropped-entry note stays above the scrolling list', async () => {
  const mounted = await mountGit({
    output: { ...OUTPUT, truncated: true },
  })
  await openOutput(mounted)
  const card = outputCard(mounted.harness)
  assert.match(elementText(card), /output\.truncated/)
  const [note] = mounted.harness.findAll((element) => hasClass(element, 'dshgg-outputTruncated'))
  assert.ok(note)
  const body = mounted.harness.findAll((element) => hasClass(element, 'dshgg-outputBody'))[0]
  assert.ok(body)
  assert.equal(
    collectElements(body, (element) => element === note).length,
    0,
    'the note is outside the scrolling rows',
  )
  await mounted.harness.dispose()
})

test('the toolbar menu opens without a repository and offers the log', async () => {
  const mounted = await mountGit({
    repositories: { sessionDirectory: '/tmp/plain', repositories: [], truncated: false },
  })
  assert.equal(toolbarButton(mounted, 'menu.more').props.disabled, false)
  await openToolbarMenu(mounted)
  const items = mounted.harness.findAll((element) => hasClass(element, 'dshgg-menuItem'))
  const showOutput = items.find((item) => elementText(item) === 'menu.showOutput')
  assert.ok(showOutput)
  assert.equal(showOutput.props.disabled, false, 'Show Output does not')
  mounted.harness.click(showOutput)
  await mounted.harness.flush()
  assert.match(elementText(outputCard(mounted.harness)), /output\.title/)
  await mounted.harness.dispose()
})
