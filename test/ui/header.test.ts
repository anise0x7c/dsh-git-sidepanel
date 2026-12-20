/**
 * Graph header controls, toolbar progress and the branch picker.
 *
 * Mounts the built bundle over the shared mini React harness and asserts
 * what the Host receives; see `support/ui-panel.ts` for the fixture.
 */

import assert from 'node:assert/strict'
import { afterEach, test } from 'node:test'
import { createBranches, createRepo, createStatus } from '../support/fixtures.ts'
import type { TestElement } from '../support/types.ts'
import {
  buttonContaining,
  buttonInside,
  collectElements,
  deferred,
  dispatchDocumentPointerdown,
  disposeUiLifetimes,
  elementText,
  escapeKeydown,
  graphHeaderButton,
  graphSection,
  hasClass,
  loadUiPanel,
  mountGit,
  openRemoteMenu,
  openToolbarMenu,
  openWorkspaceMenu,
  toolbarButton,
  workspaceButton,
} from '../support/ui-panel.ts'

afterEach(disposeUiLifetimes)

await loadUiPanel()

test('the branch menu loads local branches and checks one out', async () => {
  const mounted = await mountGit()
  const chip = mounted.harness.findAll(
    (element) =>
      element.type === 'button' && String(element.props.className).includes('dshgg-branchChip'),
  )[0]
  assert.ok(chip)
  mounted.harness.click(chip)
  await mounted.harness.flush()
  assert.ok(mounted.calls.some((call) => call.op === 'branches'))
  const feature = buttonContaining(mounted.harness, 'feature/sidebar')
  mounted.harness.click(feature)
  await mounted.harness.flush()
  const checkoutCall = mounted.calls.find((call) => call.op === 'checkout')
  assert.equal(checkoutCall?.branch, 'feature/sidebar')
  await mounted.harness.dispose()
})

test('the toolbar branch chip shows divergence with arrows and counts', async () => {
  const mounted = await mountGit()
  const [chip] = mounted.harness.findAll(
    (element) =>
      element.type === 'button' && String(element.props.className).includes('dshgg-branchChip'),
  )
  assert.ok(chip)
  const [status] = collectElements(chip, (element) => hasClass(element, 'dshgg-syncStatus'))
  assert.ok(status, 'the branch chip renders the shared sync status')
  assert.equal(elementText(status), '2 1', 'the ahead and behind counts stay visible')
  const items = collectElements(status, (element) => hasClass(element, 'dshgg-syncItem'))
  assert.deepEqual(
    items.map((item) => item.props.title),
    ['branch.ahead', 'branch.behind'],
    'each count keeps its localized tooltip',
  )
  const paths = collectElements(status, (element) => element.type === 'path').map((path) =>
    String(path.props.d),
  )
  assert.ok(
    paths.some((d) => /^M8 12\.8V3\.5/.test(d)),
    'an up arrow marks the ahead count',
  )
  assert.ok(
    paths.some((d) => /^M8 3\.2v9\.3/.test(d)),
    'a down arrow marks the behind count',
  )
  await mounted.harness.dispose()
})

test('the toolbar repository picker switches repositories while Repositories stays hidden', async () => {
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
    const [element] = mounted.harness.findAll(
      (candidate) => candidate.type === 'button' && hasClass(candidate, 'dshgg-repoChip'),
    )
    assert.ok(element, 'no repository chip rendered')
    return element
  }
  assert.match(elementText(chip()), /alpha/)
  assert.match(mounted.harness.text(), /alpha-branch/)

  mounted.harness.click(chip())
  await mounted.harness.flush()
  assert.equal(chip().props['aria-expanded'], true, 'the repository menu opens')
  const items = mounted.harness.findAll(
    (element) => element.type === 'button' && hasClass(element, 'dshgg-menuItem'),
  )
  assert.deepEqual(
    items.map((item) => elementText(item)),
    ['alpha', 'beta'],
    'the picker lists every discovered repository in order',
  )
  assert.equal(items[0]?.props['aria-checked'], true, 'the selected repository is marked')
  assert.equal(items[0]?.props.disabled, true, 'the selected repository row is not actionable')

  const betaItem = items[1]
  assert.ok(betaItem)
  mounted.harness.click(betaItem)
  await mounted.harness.flush()
  assert.equal(chip().props['aria-expanded'], false, 'choosing a repository closes the menu')
  assert.match(elementText(chip()), /beta/)
  assert.equal(mounted.calls.filter((call) => call.op === 'status').at(-1)?.repoId, 'repo-b')
  assert.equal(mounted.calls.filter((call) => call.op === 'history').at(-1)?.repoId, 'repo-b')
  assert.match(mounted.harness.text(), /beta-branch/)
  assert.equal(
    mounted.harness.findAll((element) => hasClass(element, 'dshgg-repositoriesHidden')).length,
    1,
    'the Repositories partition stays hidden',
  )
  await mounted.harness.dispose()
})

test('the toolbar repository picker and branch picker exclude each other', async () => {
  const mounted = await mountGit()
  const repoChip = (): TestElement => {
    const [element] = mounted.harness.findAll(
      (candidate) => candidate.type === 'button' && hasClass(candidate, 'dshgg-repoChip'),
    )
    assert.ok(element, 'no repository chip rendered')
    return element
  }
  const branchChip = (): TestElement => {
    const [element] = mounted.harness.findAll(
      (candidate) => candidate.type === 'button' && hasClass(candidate, 'dshgg-branchChip'),
    )
    assert.ok(element, 'no branch chip rendered')
    return element
  }
  mounted.harness.click(repoChip())
  await mounted.harness.flush()
  assert.equal(repoChip().props['aria-expanded'], true)
  mounted.harness.click(branchChip())
  await mounted.harness.flush()
  assert.equal(branchChip().props['aria-expanded'], true, 'the branch picker opens')
  assert.equal(repoChip().props['aria-expanded'], false, 'the repository picker closes')
  mounted.harness.click(repoChip())
  await mounted.harness.flush()
  assert.equal(repoChip().props['aria-expanded'], true, 'the repository picker opens')
  assert.equal(branchChip().props['aria-expanded'], false, 'the branch picker closes')
  await mounted.harness.dispose()
})

test('the toolbar repository picker offers retry when discovery fails', async () => {
  const mounted = await mountGit({ failRepositoryPages: [0] })
  const chip = (): TestElement => {
    const [element] = mounted.harness.findAll(
      (candidate) => candidate.type === 'button' && hasClass(candidate, 'dshgg-repoChip'),
    )
    assert.ok(element, 'no repository chip rendered')
    return element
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

test('the commit graph header uses the Code OSS repository action codicons', async () => {
  const mounted = await mountGit()
  const firstPath = (label: string): string => {
    const [path] = collectElements(
      graphHeaderButton(mounted, label),
      (element) => element.type === 'path',
    )
    assert.ok(path, `${label} renders a path`)
    return String(path.props.d)
  }
  assert.match(firstPath('remote.fetch'), /^M7\.5 3C7\.776/)
  assert.match(firstPath('remote.pull'), /^M4\.85 6\.15/)
  assert.match(firstPath('remote.push'), /^M4\.85 4\.85/)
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
  assert.equal(header.props.onContextMenu, undefined, 'the graph header has no context menu')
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

test('the toolbar menu and the branch picker exclude each other', async () => {
  const mounted = await mountGit()
  const chip = (): TestElement => {
    const [found] = mounted.harness.findAll(
      (element) => element.type === 'button' && hasClass(element, 'dshgg-branchChip'),
    )
    assert.ok(found, 'no branch chip rendered')
    return found
  }
  await openToolbarMenu(mounted)
  mounted.harness.click(chip())
  await mounted.harness.flush()
  assert.equal(
    toolbarButton(mounted, 'menu.more').props['aria-expanded'],
    false,
    'opening the branch picker closes the toolbar menu',
  )
  assert.equal(chip().props['aria-expanded'], true, 'the branch picker stays open')
  await openToolbarMenu(mounted)
  assert.equal(
    chip().props['aria-expanded'],
    false,
    'opening the toolbar menu closes the branch picker',
  )
  await mounted.harness.dispose()
})

test('the Workspace menu and the branch picker exclude each other', async () => {
  const mounted = await mountGit()
  const chip = (): TestElement => {
    const [found] = mounted.harness.findAll(
      (element) => element.type === 'button' && hasClass(element, 'dshgg-branchChip'),
    )
    assert.ok(found, 'no branch chip rendered')
    return found
  }
  await openWorkspaceMenu(mounted)
  mounted.harness.click(chip())
  await mounted.harness.flush()
  assert.equal(
    workspaceButton(mounted, 'menu.more').props['aria-expanded'],
    false,
    'opening the branch picker closes the Workspace menu',
  )
  assert.equal(chip().props['aria-expanded'], true, 'the branch picker stays open')
  await openWorkspaceMenu(mounted)
  assert.equal(
    chip().props['aria-expanded'],
    false,
    'opening the Workspace menu closes the branch picker',
  )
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

test('the branch picker lists remote branches and checks one out', async () => {
  const remotes = [
    { name: 'origin/main', remote: 'origin', branch: 'main' },
    { name: 'origin/release/1.0', remote: 'origin', branch: 'release/1.0' },
  ]
  const mounted = await mountGit({
    branches: createBranches(['main', 'feature/sidebar'], 'main', remotes),
  })
  const chip = (): TestElement => {
    const [element] = mounted.harness.findAll(
      (candidate) => candidate.type === 'button' && hasClass(candidate, 'dshgg-branchChip'),
    )
    assert.ok(element, 'no branch chip rendered')
    return element
  }
  const items = (): TestElement[] =>
    mounted.harness.findAll(
      (element) => element.type === 'button' && hasClass(element, 'dshgg-menuItem'),
    )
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
  mounted.harness.click(chip())
  await mounted.harness.flush()
  assert.ok(
    mounted.calls.filter((call) => call.op === 'branches').length > branchReads,
    'the branch list is read again after a remote checkout',
  )
  await mounted.harness.dispose()
})

test('an empty local branch group still shows the remote group', async () => {
  const mounted = await mountGit({
    branches: createBranches([], '', [{ name: 'origin/main', remote: 'origin', branch: 'main' }]),
  })
  mounted.harness.click(
    mounted.harness.findAll(
      (element) => element.type === 'button' && hasClass(element, 'dshgg-branchChip'),
    )[0],
  )
  await mounted.harness.flush()
  assert.match(mounted.harness.text(), /branch\.remoteHeading/)
  assert.ok(buttonContaining(mounted.harness, 'origin/main'))
  assert.match(mounted.harness.text(), /branch\.empty/)
  await mounted.harness.dispose()
})
