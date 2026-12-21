/**
 * Graph header controls, toolbar progress and the repository/branch picker.
 *
 * Mounts the built bundle over the shared real ReactDOM/DOM harness and asserts
 * what the Host receives; see `support/ui-panel.ts` for the fixture.
 */

import assert from 'node:assert/strict'
import { afterEach, test } from 'node:test'
import { createBranches, createRepo, createStatus } from '../support/fixtures.ts'
import type { TestElement } from '../support/types.ts'
import {
  buttonByLabel,
  buttonContaining,
  buttonInside,
  collectElements,
  deferred,
  dialogInput,
  dispatchDocumentPointerdown,
  disposeUiLifetimes,
  elementText,
  escapeKeydown,
  finishMotion,
  floatingPanel,
  focusedElement,
  graphHeaderButton,
  graphSection,
  hasClass,
  loadUiPanel,
  mountGit,
  openRemoteMenu,
  openToolbarMenu,
  openWorkspaceMenu,
  pickerChip,
  pickerList,
  pickerRows,
  toolbarButton,
  workspaceButton,
} from '../support/ui-panel.ts'

afterEach(disposeUiLifetimes)

await loadUiPanel()

/** Assert one control's glyph is decorative and return its shape fingerprint. */
function decorativeIconGlyph(element: TestElement, label: string): string {
  const svgs = collectElements(element, (child) => child.type === 'svg')
  assert.equal(svgs.length, 1, `${label} renders one SVG glyph`)
  const [svg] = svgs
  assert.ok(svg)
  assert.equal(
    svg.props['aria-hidden'],
    'true',
    `${label} keeps its glyph hidden from assistive technology`,
  )
  assert.equal(svg.props.focusable, false, `${label} keeps its glyph out of the tab order`)
  const paths = collectElements(svg, (child) => child.type === 'path')
  assert.ok(paths.length > 0, `${label} draws its glyph`)
  return paths.map((path) => String(path.props.d)).join('|')
}

test('the toolbar picker applies a branch at once and stays open until Close', async () => {
  const mounted = await mountGit()
  mounted.harness.click(pickerChip(mounted))
  await mounted.harness.flush()
  assert.ok(mounted.calls.some((call) => call.op === 'branches'))
  const branchRows = (): TestElement[] => pickerRows(mounted, 'branch.heading')
  assert.deepEqual(
    branchRows().map((row) => elementText(row)),
    ['main', 'feature/sidebar'],
    'the branch column lists the checked-out branch beside the others',
  )
  const currentBranch = branchRows()[0]
  assert.ok(currentBranch)
  assert.equal(currentBranch.props['aria-current'], 'true', 'the checked-out branch is marked')
  assert.equal(currentBranch.props.disabled, true, 'the checked-out branch is unavailable')
  const [check] = collectElements(currentBranch, (element) =>
    hasClass(element, 'dshgg-pickerCheck'),
  )
  assert.ok(check, 'the checked-out branch keeps its check slot')
  assert.equal(
    collectElements(check, (element) => element.type === 'svg').length,
    1,
    'the checked-out branch keeps its check glyph',
  )
  const branchReadsBeforeNoop = mounted.calls.filter((call) => call.op === 'branches').length
  mounted.harness.click(currentBranch)
  await mounted.harness.flush()
  assert.equal(
    mounted.calls.filter((call) => call.op === 'checkout').length,
    0,
    'the unavailable checked-out branch runs no checkout',
  )
  assert.equal(
    mounted.calls.filter((call) => call.op === 'branches').length,
    branchReadsBeforeNoop,
    'the unavailable checked-out branch does not refresh the list',
  )
  assert.equal(
    pickerChip(mounted).props['aria-expanded'],
    true,
    'activating the checked-out branch keeps the panel open',
  )
  const branchReads = mounted.calls.filter((call) => call.op === 'branches').length
  const feature = buttonContaining(mounted.harness, 'feature/sidebar')
  mounted.harness.click(feature)
  await mounted.harness.flush()
  assert.equal(
    pickerChip(mounted).props['aria-expanded'],
    true,
    'choosing a branch keeps the panel open',
  )
  const checkoutCall = mounted.calls.find((call) => call.op === 'checkout')
  assert.equal(checkoutCall?.branch, 'feature/sidebar')
  assert.equal(checkoutCall?.repoId, 'repo-1')
  assert.ok(
    mounted.calls.filter((call) => call.op === 'branches').length > branchReads,
    'the branch list refreshes after the checkout',
  )
  assert.ok(buttonContaining(mounted.harness, 'feature/sidebar'), 'the list stays visible')
  mounted.harness.click(buttonContaining(mounted.harness, 'action.close'))
  await mounted.harness.flush()
  assert.equal(pickerChip(mounted).props['aria-expanded'], false, 'Close dismisses the panel')
  assert.equal(
    mounted.calls.filter((call) => call.op === 'checkout').length,
    1,
    'Close runs no Git command',
  )
  await mounted.harness.dispose()
})

test('the toolbar picker branch summary shows divergence with arrows and counts', async () => {
  const mounted = await mountGit()
  const chip = pickerChip(mounted)
  const [status] = collectElements(chip, (element) => hasClass(element, 'dshgg-syncStatus'))
  assert.ok(status, 'the branch chip renders the shared sync status')
  assert.equal(elementText(status), '2 1', 'the ahead and behind counts stay visible')
  const items = collectElements(status, (element) => hasClass(element, 'dshgg-syncItem'))
  assert.deepEqual(
    items.map((item) => item.props.title),
    ['branch.ahead', 'branch.behind'],
    'each count keeps its localized tooltip',
  )
  const glyphs = items.map((item) => decorativeIconGlyph(item, 'the divergence count'))
  assert.equal(glyphs.length, 2, 'ahead and behind each render one glyph')
  assert.notEqual(glyphs[0], glyphs[1], 'the ahead and behind counts use distinct arrows')
  await mounted.harness.dispose()
})

test('the toolbar picker switches repositories at once and keeps the panel open', async () => {
  const alpha = {
    repoId: 'repo-a',
    name: 'alpha',
    root: '/repo/alpha',
    relativePath: 'alpha',
    containsSession: false,
    kind: 'repository' as const,
  }
  const beta = {
    repoId: 'repo-b',
    name: 'beta',
    root: '/repo/beta',
    relativePath: 'beta',
    containsSession: false,
    kind: 'repository' as const,
  }
  const mounted = await mountGit({
    repositories: {
      sessionDirectory: '/repo',
      repositories: [alpha, beta],
      truncated: false,
    },
    branchesByRepo: {
      'repo-a': createBranches(['main', 'feature/sidebar'], 'main'),
      'repo-b': createBranches(['beta-main', 'beta-feature'], 'beta-main'),
    },
    statusPages: [
      createStatus({
        repo: createRepo({ root: '/repo/alpha', cwd: '/repo/alpha', branch: 'alpha-branch' }),
      }),
      createStatus({
        repo: createRepo({ root: '/repo/beta', cwd: '/repo/beta', branch: 'beta-branch' }),
      }),
    ],
  })
  const chip = (): TestElement => {
    return pickerChip(mounted)
  }
  assert.match(elementText(chip()), /alpha/)
  assert.match(mounted.harness.text(), /alpha-branch/)

  mounted.harness.click(chip())
  await mounted.harness.flush()
  assert.equal(chip().props['aria-expanded'], true, 'the picker panel opens')
  const items = pickerRows(mounted, 'sections.repositories')
  assert.deepEqual(
    items.map((item) => elementText(item)),
    ['alpha', 'beta'],
    'the picker lists every discovered repository in order',
  )
  assert.deepEqual(
    pickerRows(mounted, 'branch.heading').map((item) => elementText(item)),
    ['main', 'feature/sidebar'],
    'the same picker lists the selected repository branches',
  )
  assert.equal(items[0]?.props['aria-current'], 'true', 'the selected repository is marked')
  assert.equal(items[1]?.props['aria-current'], undefined, 'only the applied repository is marked')
  assert.notEqual(items[0]?.props.disabled, true, 'the selected repository row stays focusable')

  const betaItem = items[1]
  assert.ok(betaItem)
  mounted.harness.click(betaItem)
  await mounted.harness.flush()
  await mounted.harness.flush()
  assert.equal(chip().props['aria-expanded'], true, 'choosing a repository keeps the panel open')
  assert.match(elementText(chip()), /beta/, 'the toolbar follows the applied repository at once')
  assert.equal(
    mounted.calls.filter((call) => call.op === 'status').at(-1)?.repoId,
    'repo-b',
    'choosing a repository reads the new repository status',
  )
  assert.equal(
    mounted.calls.filter((call) => call.op === 'history').at(-1)?.repoId,
    'repo-b',
    'the commit graph follows the applied repository',
  )
  const appliedRepositories = pickerRows(mounted, 'sections.repositories')
  assert.equal(
    appliedRepositories[1]?.props['aria-current'],
    'true',
    'the applied repository is marked',
  )
  assert.deepEqual(
    pickerRows(mounted, 'branch.heading').map((item) => elementText(item)),
    ['beta-main', 'beta-feature'],
    'the branch column shows the applied repository branches',
  )
  const appliedBranches = pickerRows(mounted, 'branch.heading')
  assert.equal(
    appliedBranches[0]?.props['aria-current'],
    'true',
    'the checked-out branch in the new repository is marked',
  )
  assert.equal(
    appliedBranches[0]?.props.disabled,
    true,
    'the checked-out branch in the new repository is unavailable',
  )
  assert.equal(
    appliedBranches[1]?.props.disabled,
    false,
    'the other branch in the new repository stays selectable',
  )
  assert.equal(
    mounted.calls.filter((call) => call.op === 'branches').at(-1)?.repoId,
    'repo-b',
    'switching a repository reads its branch list',
  )

  const betaBranch = pickerRows(mounted, 'branch.heading')[1]
  assert.ok(betaBranch)
  mounted.harness.click(betaBranch)
  await mounted.harness.flush()
  assert.equal(chip().props['aria-expanded'], true, 'choosing a branch keeps the panel open')
  const checkoutCall = mounted.calls.filter((call) => call.op === 'checkout').at(-1)
  assert.equal(checkoutCall?.repoId, 'repo-b', 'the checkout runs in the applied repository')
  assert.equal(checkoutCall?.branch, 'beta-feature', 'the chosen branch is checked out at once')
  assert.match(mounted.harness.text(), /beta-branch/)
  assert.equal(
    mounted.harness.findAll((element) => hasClass(element, 'dshgg-repositoriesHidden')).length,
    1,
    'the Repositories partition stays hidden',
  )
  mounted.harness.click(buttonContaining(mounted.harness, 'action.close'))
  await mounted.harness.flush()
  assert.equal(chip().props['aria-expanded'], false, 'Close dismisses the panel')
  await mounted.harness.dispose()
})

test('the toolbar picker opens the shared floating panel with both groups', async () => {
  const mounted = await mountGit()
  assert.equal(
    mounted.harness.findAll(
      (element) =>
        element.type === 'button' &&
        (hasClass(element, 'dshgg-repoChip') || hasClass(element, 'dshgg-branchChip')),
    ).length,
    0,
    'the separate repository and branch triggers are gone',
  )
  assert.equal(pickerChip(mounted).props['aria-haspopup'], 'dialog')
  assert.equal(
    pickerChip(mounted).children.filter(
      (child): child is TestElement =>
        child !== null &&
        typeof child === 'object' &&
        !Array.isArray(child) &&
        child.type === 'svg',
    ).length,
    0,
    'the picker trigger draws no repository icon',
  )
  mounted.harness.click(pickerChip(mounted))
  await mounted.harness.flush()
  assert.equal(pickerChip(mounted).props['aria-expanded'], true, 'the combined picker opens')
  const { dialog, footer } = floatingPanel(mounted.harness, false, 1)
  assert.equal(dialog.props['aria-label'], 'picker.label')
  assert.equal(
    mounted.harness.findAll((element) => element.props.role === 'menu').length,
    0,
    'the picker no longer renders a dropdown menu',
  )
  assert.match(elementText(footer), /action\.close/, 'the panel offers a close action')
  assert.doesNotMatch(elementText(footer), /action\.confirm/, 'choices apply without confirm')
  const filter = dialogInput(mounted, 'picker.filter')
  assert.ok(filter, 'the panel opens with a filter field')
  assert.equal(focusedElement(), filter, 'the filter field takes focus instead of Close')
  const [columns] = mounted.harness.findAll((element) => hasClass(element, 'dshgg-pickerColumns'))
  assert.ok(columns, 'the picker lays its sections out in columns')
  assert.equal(
    collectElements(columns, (element) => hasClass(element, 'dshgg-pickerList')).length,
    2,
    'repositories and branches keep separate scrolling lists',
  )
  assert.deepEqual(
    pickerRows(mounted, 'sections.repositories').map((item) => elementText(item)),
    ['repo'],
  )
  assert.deepEqual(
    pickerRows(mounted, 'branch.heading').map((item) => elementText(item)),
    ['main', 'feature/sidebar'],
  )
  mounted.harness.click(pickerChip(mounted))
  await mounted.harness.flush()
  assert.equal(pickerChip(mounted).props['aria-expanded'], false, 'the combined picker closes')
  await finishMotion(mounted.harness)
  assert.equal(
    mounted.harness.findAll((element) => element.props.role === 'alertdialog').length,
    0,
    'the closed picker panel leaves after its animation',
  )
  await mounted.harness.dispose()
})

test('Close dismisses the toolbar picker without running Git', async () => {
  const mounted = await mountGit()
  mounted.harness.click(pickerChip(mounted))
  await mounted.harness.flush()
  floatingPanel(mounted.harness, false, 1)
  const callsBeforeClose = [...mounted.calls]
  mounted.harness.click(buttonContaining(mounted.harness, 'action.close'))
  await mounted.harness.flush()
  assert.equal(pickerChip(mounted).props['aria-expanded'], false, 'the picker panel closes')
  assert.deepEqual(mounted.calls, callsBeforeClose, 'closing the picker runs no Git command')
  await finishMotion(mounted.harness)
  assert.equal(
    mounted.harness.findAll((element) => element.props.role === 'alertdialog').length,
    0,
    'the closed picker panel leaves after its animation',
  )
  await mounted.harness.dispose()
})

test('the toolbar picker offers repository retry when discovery fails', async () => {
  const mounted = await mountGit({ failRepositoryPages: [0] })
  const chip = (): TestElement => {
    return pickerChip(mounted)
  }
  assert.equal(chip().props.disabled, false, 'a failed discovery stays reachable for retry')
  mounted.harness.click(chip())
  await mounted.harness.flush()
  assert.match(mounted.harness.text(), /git said no/)
  mounted.harness.click(buttonContaining(mounted.harness, 'retry'))
  await mounted.harness.flush()
  assert.match(elementText(chip()), /repo/)
  assert.equal(mounted.calls.filter((call) => call.op === 'repositories').length, 2)
  await mounted.harness.dispose()
})

test('the commit graph header fetches and reports success', async () => {
  const mounted = await mountGit({ menuService: true })
  await openRemoteMenu(mounted)
  assert.ok(
    mounted.calls.some((call) => call.op === 'remotes'),
    'opening the overflow menu reads the configured remotes',
  )
  assert.equal(graphHeaderButton(mounted, 'remote.fetch').props.disabled, false)
  const statusBefore = mounted.calls.filter((call) => call.op === 'status').length
  mounted.harness.click(graphHeaderButton(mounted, 'remote.fetch'))
  await mounted.harness.flush()
  assert.equal(mounted.calls.filter((call) => call.op === 'fetch-all-prune').length, 1)
  assert.equal(
    mounted.harness.findAll((element) => hasClass(element, 'dshgg-menuItem')).length,
    0,
    'starting an action closes the menu',
  )
  assert.deepEqual(mounted.components.notifications, [{ text: 'remote.fetchDone', success: true }])
  assert.ok(
    mounted.calls.filter((call) => call.op === 'status').length > statusBefore,
    'a successful remote action refreshes the status',
  )
  await mounted.harness.dispose()
})

test('the commit graph header runs pull and push', async () => {
  const mounted = await mountGit()
  mounted.harness.click(graphHeaderButton(mounted, 'remote.pull'))
  await mounted.harness.flush()
  const pull = mounted.calls.filter((call) => call.op === 'pull').at(-1)
  assert.equal(pull?.rebase, false, 'Pull merges the upstream')
  mounted.harness.click(graphHeaderButton(mounted, 'remote.push'))
  await mounted.harness.flush()
  assert.equal(mounted.calls.filter((call) => call.op === 'push').length, 1)
  assert.deepEqual(mounted.components.notifications, [
    { text: 'remote.pullDone', success: true },
    { text: 'remote.pushDone', success: true },
  ])
  await mounted.harness.dispose()
})

test('the commit graph header gives each repository action its own decorative glyph', async () => {
  const mounted = await mountGit()
  const glyphs = ['remote.fetch', 'remote.pull', 'remote.push'].map((label) =>
    decorativeIconGlyph(graphHeaderButton(mounted, label), label),
  )
  assert.equal(
    new Set(glyphs).size,
    3,
    'fetch, pull and push keep three distinct decorative glyphs',
  )
  await mounted.harness.dispose()
})

test('the commit graph header owns fetch, pull, push and the overflow menu', async () => {
  const mounted = await mountGit()
  for (const label of ['remote.fetch', 'remote.pull', 'remote.push', 'menu.more']) {
    assert.ok(graphHeaderButton(mounted, label), `${label} lives in the graph header`)
  }
  const [toolbar] = mounted.harness.findAll((element) => hasClass(element, 'dshgg-toolbar'))
  assert.ok(toolbar, 'no panel toolbar rendered')
  assert.equal(
    collectElements(
      toolbar,
      (element) => element.type === 'button' && element.props['aria-label'] === 'menu.more',
    ).length,
    1,
    'the toolbar owns its own More actions menu',
  )
  for (const label of ['remote.statusSync', 'remote.statusPublish', 'remote.fetch']) {
    assert.equal(
      collectElements(
        toolbar,
        (element) => element.type === 'button' && element.props['aria-label'] === label,
      ).length,
      0,
      `the toolbar no longer owns ${label}`,
    )
  }
  assert.ok(buttonInside(toolbar, 'refresh'), 'the refresh control stays in the toolbar')
  assert.equal(
    toolbarButton(mounted, 'menu.more').props.title,
    'menu.more',
    'the toolbar trigger names more actions',
  )
  const [header] = collectElements(graphSection(mounted), (element) =>
    hasClass(element, 'dshgg-sectionHeader'),
  )
  assert.ok(header, 'no graph section header rendered')
  const headerMenuOpens = mounted.menu.opens.length
  mounted.harness.contextmenu(header, { clientX: 3, clientY: 4 })
  assert.equal(mounted.menu.opens.length, headerMenuOpens, 'the graph header has no context menu')
  assert.equal(header.props['aria-haspopup'], undefined)
  assert.equal(
    graphHeaderButton(mounted, 'menu.more').props.title,
    'menu.more',
    'the overflow trigger names more actions',
  )
  await openRemoteMenu(mounted)
  const overflowMenus = mounted.harness.findAll((element) => element.props.role === 'menu')
  assert.equal(overflowMenus.length, 1, 'the graph overflow menu draws one popup')
  assert.equal(
    mounted.harness.findAll((element) => hasClass(element, 'dshgg-menu')).length,
    1,
    'no menu popup nests inside another',
  )
  const [overflowMenu] = overflowMenus
  assert.ok(overflowMenu, 'the overflow menu did not open')
  assert.equal(overflowMenu.props['aria-label'], 'menu.more')
  assert.ok(
    buttonContaining(mounted.harness, 'menu.refreshHistory'),
    'Refresh history sits in the same overflow menu',
  )
  await openRemoteMenu(mounted)
  assert.equal(
    header.props['data-hover'],
    undefined,
    'the graph header keeps the whole-header highlight like every other header',
  )
  const toggle = (): TestElement => {
    const [element] = collectElements(
      graphSection(mounted),
      (candidate) => candidate.type === 'button' && hasClass(candidate, 'dshgg-sectionToggle'),
    )
    assert.ok(element, 'no graph section toggle rendered')
    return element
  }
  assert.equal(toggle().props['aria-expanded'], true)
  mounted.harness.click(toggle())
  await mounted.harness.flush()
  assert.equal(toggle().props['aria-expanded'], false, 'the graph section collapses')
  for (const label of ['remote.fetch', 'remote.pull', 'remote.push']) {
    assert.ok(graphHeaderButton(mounted, label), `${label} survives the collapse`)
  }
  await mounted.harness.dispose()
})

test('the toolbar menu offers the view toggles and Show Output and closes on Show Output', async () => {
  const mounted = await mountGit()
  const trigger = toolbarButton(mounted, 'menu.more')
  assert.equal(trigger.props['aria-haspopup'], 'menu')
  assert.equal(trigger.props['aria-expanded'], false, 'the toolbar menu starts closed')
  await openToolbarMenu(mounted)
  assert.equal(toolbarButton(mounted, 'menu.more').props['aria-expanded'], true)
  const popups = mounted.harness.findAll((element) => element.props.role === 'menu')
  assert.equal(popups.length, 1, 'the toolbar menu draws one popup')
  const [menu] = popups
  assert.ok(menu, 'the toolbar menu did not open')
  assert.equal(menu.props['aria-label'], 'menu.more')
  const items = mounted.harness.findAll((element) => hasClass(element, 'dshgg-menuItem'))
  assert.deepEqual(
    items.map((item) => elementText(item)),
    ['sections.repositories', 'sections.workspace', 'sections.graph', 'menu.showOutput'],
    'the toolbar menu keeps the three view toggles in partition order above Show Output',
  )
  const showOutput = items.find((item) => elementText(item) === 'menu.showOutput')
  assert.ok(showOutput)
  mounted.harness.click(showOutput)
  await mounted.harness.flush()
  assert.equal(
    toolbarButton(mounted, 'menu.more').props['aria-expanded'],
    false,
    'choosing Show Output closes the toolbar menu',
  )
  assert.ok(
    mounted.calls.some((call) => call.op === 'output'),
    'Show Output opens the output card',
  )
  await mounted.harness.dispose()
})

test('Escape and an outside press close the toolbar menu', async () => {
  const mounted = await mountGit()
  await openToolbarMenu(mounted)
  const closed = escapeKeydown()
  await mounted.harness.flush()
  assert.equal(closed.prevented, false, 'the toolbar menu does not consume Escape')
  assert.equal(
    toolbarButton(mounted, 'menu.more').props['aria-expanded'],
    false,
    'Escape closes the toolbar menu',
  )
  await openToolbarMenu(mounted)
  dispatchDocumentPointerdown({})
  await mounted.harness.flush()
  assert.equal(
    toolbarButton(mounted, 'menu.more').props['aria-expanded'],
    false,
    'an outside pointerdown closes the toolbar menu',
  )
  await mounted.harness.dispose()
})

test('the toolbar menu and the picker exclude each other', async () => {
  const mounted = await mountGit()
  const chip = (): TestElement => pickerChip(mounted)
  await openToolbarMenu(mounted)
  mounted.harness.click(chip())
  await mounted.harness.flush()
  assert.equal(
    toolbarButton(mounted, 'menu.more').props['aria-expanded'],
    false,
    'opening the picker closes the toolbar menu',
  )
  assert.equal(chip().props['aria-expanded'], true, 'the picker stays open')
  await openToolbarMenu(mounted)
  assert.equal(chip().props['aria-expanded'], false, 'opening the toolbar menu closes the picker')
  await mounted.harness.dispose()
})

test('the Workspace menu and the picker exclude each other', async () => {
  const mounted = await mountGit()
  const chip = (): TestElement => pickerChip(mounted)
  await openWorkspaceMenu(mounted)
  mounted.harness.click(chip())
  await mounted.harness.flush()
  assert.equal(
    workspaceButton(mounted, 'menu.more').props['aria-expanded'],
    false,
    'opening the picker closes the Workspace menu',
  )
  assert.equal(chip().props['aria-expanded'], true, 'the picker stays open')
  await openWorkspaceMenu(mounted)
  assert.equal(chip().props['aria-expanded'], false, 'opening the Workspace menu closes the picker')
  await mounted.harness.dispose()
})

test('the toolbar menu stays reachable without a repository', async () => {
  const mounted = await mountGit({
    repositories: { sessionDirectory: '/tmp/plain', repositories: [], truncated: false },
  })
  assert.equal(
    toolbarButton(mounted, 'menu.more').props.disabled,
    false,
    'the log stays reachable while repository discovery is failing',
  )
  await openToolbarMenu(mounted)
  const items = mounted.harness.findAll((element) => hasClass(element, 'dshgg-menuItem'))
  assert.deepEqual(
    items.map((item) => elementText(item)),
    ['sections.repositories', 'sections.workspace', 'sections.graph', 'menu.showOutput'],
    'the toolbar menu keeps the view options and the log without a repository',
  )
  const showOutput = items.find((item) => elementText(item) === 'menu.showOutput')
  assert.ok(showOutput)
  assert.equal(showOutput.props.disabled, false, 'Show Output only reads the Host log')
  await mounted.harness.dispose()
})

test('a running operation dims the refresh control but not Show Output', async () => {
  let release!: () => void
  const pending = new Promise<void>((resolve) => {
    release = resolve
  })
  const mounted = await mountGit({ pending: { op: 'stage', until: pending } })
  const [row] = mounted.harness.findAll((element) => hasClass(element, 'dshgg-fileRow'))
  assert.ok(row, 'no changed-file row rendered')
  mounted.harness.click(buttonInside(row, 'actions.stage'))
  await mounted.harness.flush()
  assert.equal(
    toolbarButton(mounted, 'refresh').props.disabled,
    true,
    'a running operation disables the refresh control',
  )
  await openToolbarMenu(mounted)
  assert.equal(toolbarButton(mounted, 'menu.more').props['aria-expanded'], true)
  const items = mounted.harness.findAll((element) => hasClass(element, 'dshgg-menuItem'))
  const item = items.find((candidate) => elementText(candidate) === 'menu.showOutput')
  assert.ok(item, 'the toolbar menu lists Show Output')
  assert.equal(item.props.disabled, false, 'reading the log is not blocked by the lock')
  release()
  await mounted.harness.flush()
  await mounted.harness.dispose()
})

test('the toolbar shows an indeterminate progress bar while the panel loads', async (t) => {
  const gate = deferred()
  const mounted = await mountGit({ statusGates: [gate.promise] })
  t.after(async () => {
    gate.release()
    await mounted.harness.flush()
    await mounted.harness.dispose()
  })
  const progressBars = (): TestElement[] =>
    mounted.harness.findAll((element) => element.props.role === 'progressbar')
  assert.equal(progressBars().length, 1, 'the opening load shows the progress bar')
  const [bar] = progressBars()
  assert.ok(bar)
  assert.ok(hasClass(bar, 'dshgg-progress'), 'the bar is the toolbar track')
  assert.equal(bar.props['aria-label'], 'progress.label', 'the bar carries a localized label')
  assert.equal(
    collectElements(bar, (element) => hasClass(element, 'dshgg-progressBar')).length,
    1,
    'the track holds the sweeping segment',
  )
  gate.release()
  await mounted.harness.flush()
  assert.equal(progressBars().length, 1, 'a brief load holds the bar for its minimum time')
  mounted.harness.runTimeouts()
  await mounted.harness.flush()
  assert.equal(progressBars().length, 0, 'the settled panel shows no progress bar')
})

test('the toolbar progress bar follows a running operation', async (t) => {
  let release = (): void => {}
  const until = new Promise<void>((resolve) => {
    release = resolve
  })
  const mounted = await mountGit({ pending: { op: 'stage', until } })
  t.after(async () => {
    release()
    await mounted.harness.flush()
    await mounted.harness.dispose()
  })
  const progressBars = (): TestElement[] =>
    mounted.harness.findAll((element) => element.props.role === 'progressbar')
  // The opening load's answer already arrived; let its minimum visible time
  // pass so the panel is idle before the operation starts.
  mounted.harness.runTimeouts()
  await mounted.harness.flush()
  assert.equal(progressBars().length, 0, 'an idle panel shows no progress bar')
  const rows = mounted.harness.findAll(
    (element) =>
      String(element.props?.className ?? '').includes('dshgg-fileRow') &&
      element.props?.title === 'src/app.js',
  )
  const row = rows[rows.length - 1]
  assert.ok(row, 'the unstaged file row is missing')
  mounted.harness.click(buttonInside(row, 'actions.stage'))
  await mounted.harness.flush()
  assert.equal(progressBars().length, 1, 'the running stage shows the bar')
  release()
  await mounted.harness.flush()
  assert.equal(progressBars().length, 1, 'a finished operation still holds the minimum time')
  mounted.harness.runTimeouts()
  await mounted.harness.flush()
  assert.equal(progressBars().length, 0, 'the bar leaves when the operation and minimum finish')
})

test('the overflow menu keeps only actions that are not in the header', async () => {
  const mounted = await mountGit()
  await openRemoteMenu(mounted)
  assert.deepEqual(
    mounted.harness
      .findAll((element) => element.type === 'button' && hasClass(element, 'dshgg-menuItem'))
      .map((item) => elementText(item)),
    ['remote.sync', 'menu.refreshHistory'],
  )
  for (const label of ['remote.fetch', 'remote.pull', 'remote.push', 'remote.pullRebase']) {
    assert.equal(
      mounted.harness.findAll(
        (element) => element.type === 'button' && elementText(element) === label,
      ).length,
      0,
      `no ${label} menu item remains`,
    )
  }
  assert.equal(
    mounted.harness.findAll(
      (element) =>
        element.type === 'button' &&
        hasClass(element, 'dshgg-menuItem') &&
        elementText(element) === 'remote.group',
    ).length,
    0,
    'no Remote group remains',
  )
  await mounted.harness.dispose()
})

test('the toolbar picker lists remote branches and checks one out at once', async () => {
  const remotes = [
    { name: 'origin/main', remote: 'origin', branch: 'main' },
    { name: 'origin/release/1.0', remote: 'origin', branch: 'release/1.0' },
  ]
  const mounted = await mountGit({
    branches: createBranches(['main', 'feature/sidebar'], 'main', remotes),
  })
  const chip = (): TestElement => pickerChip(mounted)
  const items = (): TestElement[] => pickerRows(mounted, 'branch.heading')
  mounted.harness.click(chip())
  await mounted.harness.flush()
  assert.match(mounted.harness.text(), /branch\.remoteHeading/)
  assert.deepEqual(
    items().map((item) => elementText(item)),
    ['main', 'feature/sidebar', 'origin/main', 'origin/release/1.0'],
    'local branches come first, then the remote group',
  )
  const remoteItem = items()[2]
  assert.ok(remoteItem)
  assert.equal(
    collectElements(remoteItem, (element) => element.type === 'svg').length,
    1,
    'remote branches carry the cloud icon',
  )
  const historyBefore = mounted.calls.filter((call) => call.op === 'history').length
  const branchReads = mounted.calls.filter((call) => call.op === 'branches').length
  mounted.harness.click(remoteItem)
  await mounted.harness.flush()
  const checkedOut = mounted.calls.filter((call) => call.op === 'checkout-remote').at(-1)
  assert.equal(checkedOut?.remote, 'origin')
  assert.equal(checkedOut?.branch, 'main')
  assert.deepEqual(mounted.components.notifications, [
    { text: 'branch.checkedOutRemote', success: true },
  ])
  assert.ok(
    mounted.calls.filter((call) => call.op === 'history').length > historyBefore,
    'a remote checkout refreshes the graph',
  )
  assert.ok(
    mounted.calls.filter((call) => call.op === 'branches').length > branchReads,
    'the branch list is read again after a remote checkout',
  )
  assert.equal(chip().props['aria-expanded'], true, 'choosing a remote branch keeps the panel open')
  mounted.harness.click(buttonContaining(mounted.harness, 'action.close'))
  await finishMotion(mounted.harness)
  assert.equal(chip().props['aria-expanded'], false, 'Close dismisses the panel')
  await mounted.harness.dispose()
})

test('the toolbar picker filters both columns and rows are one keyboard stop each', async () => {
  const remotes = [
    { name: 'origin/main', remote: 'origin', branch: 'main' },
    { name: 'origin/feature/remote', remote: 'origin', branch: 'feature/remote' },
  ]
  const mounted = await mountGit({
    branches: createBranches(['main', 'feature/sidebar', 'release/1.0'], 'main', remotes),
  })
  const chip = (): TestElement => pickerChip(mounted)
  const branches = (): TestElement[] => pickerRows(mounted, 'branch.heading')
  mounted.harness.click(chip())
  await mounted.harness.flush()
  assert.equal(
    branches().find((row) => elementText(row) === 'main')?.props['aria-current'],
    'true',
    'the checked-out branch is marked',
  )
  assert.equal(
    branches().find((row) => elementText(row) === 'main')?.props.disabled,
    true,
    'the checked-out branch is unavailable',
  )
  assert.equal(
    branches().find((row) => elementText(row) === 'feature/sidebar')?.props.disabled,
    false,
    'another local branch stays selectable',
  )
  assert.deepEqual(
    branches().map((row) => row.props.tabIndex),
    [-1, 0, -1, -1, -1],
    'the branch list is one tab stop on its first available row',
  )

  const input = dialogInput(mounted, 'picker.filter')
  assert.ok(input)
  mounted.harness.change(input, 'feat')
  await mounted.harness.flush()
  assert.deepEqual(
    branches().map((row) => elementText(row)),
    ['feature/sidebar', 'origin/feature/remote'],
    'the filter narrows the branch column',
  )
  assert.match(
    mounted.harness.text(),
    /branch\.remoteHeading/,
    'matching remotes keep their group label',
  )
  assert.equal(pickerRows(mounted, 'sections.repositories').length, 0)
  assert.match(mounted.harness.text(), /picker\.noMatches/, 'an unmatched column says so')
  mounted.harness.click(buttonByLabel(mounted.harness, 'picker.clear'))
  await mounted.harness.flush()
  assert.equal(branches().length, 5, 'clearing the filter restores both groups')
  assert.equal(dialogInput(mounted, 'picker.filter')?.props.value, '')

  const changed = dialogInput(mounted, 'picker.filter')
  assert.ok(changed)
  mounted.harness.change(changed, 'nope')
  await mounted.harness.flush()
  assert.equal(branches().length, 0)
  assert.equal(pickerRows(mounted, 'sections.repositories').length, 0)
  assert.match(mounted.harness.text(), /picker\.noMatches/, 'an empty result explains itself')

  const cleared = dialogInput(mounted, 'picker.filter')
  assert.ok(cleared)
  mounted.harness.change(cleared, '')
  await mounted.harness.flush()
  assert.ok(pickerList(mounted, 'branch.heading'), 'the branch column keeps its scrolling list')
  const active = (): number => branches().findIndex((row) => row.props.tabIndex === 0)
  const activeRow = (): TestElement => {
    const row = branches()[active()]
    assert.ok(row, 'no active picker row')
    return row
  }
  const filterField = (): TestElement => {
    const field = dialogInput(mounted, 'picker.filter')
    assert.ok(field, 'no picker filter field')
    return field
  }
  assert.equal(active(), 1, 'the checker skips the unavailable checked-out branch')
  let prevented = false
  mounted.harness.keydown(activeRow(), {
    key: 'ArrowDown',
    preventDefault: () => {
      prevented = true
    },
  })
  await mounted.harness.flush()
  assert.ok(prevented, 'arrow keys stay inside the list')
  assert.equal(active(), 2, 'ArrowDown moves to the next available row')
  mounted.harness.keydown(activeRow(), { key: 'End' })
  await mounted.harness.flush()
  assert.equal(active(), 4, 'End jumps to the last row')
  mounted.harness.keydown(activeRow(), { key: 'Home' })
  await mounted.harness.flush()
  assert.equal(
    active(),
    1,
    'Home returns to the first available row, skipping the checked-out branch',
  )
  let returned = false
  mounted.harness.keydown(activeRow(), {
    key: 'ArrowUp',
    preventDefault: () => {
      returned = true
    },
  })
  await mounted.harness.flush()
  assert.ok(returned, 'ArrowUp from the first available row is handled')
  assert.equal(active(), 1, 'ArrowUp from the first available row stays there')
  assert.equal(focusedElement(), filterField(), 'ArrowUp returns focus to the filter field')
  mounted.harness.click(buttonContaining(mounted.harness, 'action.close'))
  await mounted.harness.dispose()
})

test('the toolbar picker filter and arrows skip the unavailable checked-out branch', async () => {
  const mounted = await mountGit({
    branches: createBranches(['main', 'release']),
  })
  const chip = (): TestElement => pickerChip(mounted)
  const branchRows = (): TestElement[] => pickerRows(mounted, 'branch.heading')
  mounted.harness.click(chip())
  await mounted.harness.flush()
  assert.equal(branchRows()[0]?.props.disabled, true, 'the checked-out branch is unavailable')
  assert.equal(branchRows()[0]?.props['aria-current'], 'true', 'the checked-out branch is marked')
  assert.deepEqual(
    branchRows().map((row) => row.props.tabIndex),
    [-1, 0],
    'the roving tab stop starts on the first available row',
  )
  const input = dialogInput(mounted, 'picker.filter')
  assert.ok(input)
  mounted.harness.change(input, 'a')
  await mounted.harness.flush()
  assert.deepEqual(
    branchRows().map((row) => elementText(row)),
    ['main', 'release'],
    'the filter matches the unavailable checked-out branch beside an available one',
  )
  assert.equal(
    pickerRows(mounted, 'sections.repositories').length,
    0,
    'the repository column has no match for this filter',
  )
  mounted.harness.focus(input)
  let prevented = false
  mounted.harness.keydown(input, {
    key: 'ArrowDown',
    preventDefault: () => {
      prevented = true
    },
  })
  await mounted.harness.flush()
  assert.ok(prevented, 'ArrowDown from the filter is handled')
  assert.equal(
    focusedElement(),
    branchRows()[1],
    'ArrowDown from the filter lands on the first available branch row',
  )
  mounted.harness.keydown(focusedElement() ?? input, { key: 'Home' })
  await mounted.harness.flush()
  assert.equal(focusedElement(), branchRows()[1], 'Home skips the unavailable checked-out branch')
  let returned = false
  mounted.harness.keydown(focusedElement() ?? input, {
    key: 'ArrowUp',
    preventDefault: () => {
      returned = true
    },
  })
  await mounted.harness.flush()
  assert.ok(returned, 'ArrowUp from the first available row is handled')
  assert.equal(
    focusedElement(),
    input,
    'ArrowUp from the first available row returns to the filter',
  )

  mounted.harness.change(input, 'main')
  await mounted.harness.flush()
  assert.deepEqual(
    branchRows().map((row) => elementText(row)),
    ['main'],
    'the filter can leave only the checked-out branch row',
  )
  assert.equal(
    branchRows()[0]?.props.disabled,
    true,
    'the remaining current branch stays unavailable',
  )
  assert.deepEqual(
    branchRows().map((row) => row.props.tabIndex),
    [-1],
    'a column with no available row keeps no tab stop',
  )
  assert.equal(pickerRows(mounted, 'sections.repositories').length, 0)
  mounted.harness.focus(input)
  mounted.harness.keydown(input, { key: 'ArrowDown' })
  await mounted.harness.flush()
  assert.equal(
    focusedElement(),
    input,
    'ArrowDown stays on the filter when no row is available instead of faking activation',
  )

  mounted.harness.change(input, '')
  await mounted.harness.flush()
  assert.deepEqual(
    branchRows().map((row) => row.props.tabIndex),
    [-1, 0],
    'clearing the filter restores the first available row tab stop',
  )
  mounted.harness.focus(input)
  mounted.harness.keydown(input, { key: 'ArrowDown' })
  await mounted.harness.flush()
  const firstAvailable = focusedElement()
  assert.ok(firstAvailable && hasClass(firstAvailable, 'dshgg-pickerRow'))
  assert.equal(
    elementText(firstAvailable),
    'repo',
    'ArrowDown from the filter lands on the first available row across columns',
  )
  mounted.harness.click(buttonContaining(mounted.harness, 'action.close'))
  await mounted.harness.dispose()
})

test('an empty local branch group still shows the remote group', async () => {
  const mounted = await mountGit({
    branches: createBranches([], '', [{ name: 'origin/main', remote: 'origin', branch: 'main' }]),
  })
  mounted.harness.click(pickerChip(mounted))
  await mounted.harness.flush()
  assert.match(mounted.harness.text(), /branch\.remoteHeading/)
  assert.ok(buttonContaining(mounted.harness, 'origin/main'))
  assert.match(mounted.harness.text(), /branch\.empty/)
  await mounted.harness.dispose()
})
