/**
 * Change list rows: grouping, file-type icons, status letters and the
 * Workspace header's list/tree view menu.
 *
 * Mounts the built bundle over the shared real ReactDOM/DOM harness and asserts
 * what the Host receives; see `support/ui-panel.ts` for the fixture.
 */

import assert from 'node:assert/strict'
import { afterEach, test } from 'node:test'
import { createElement } from 'react'
import {
  LEGACY_CHANGE_SORT_KEY,
  LEGACY_CHANGE_VIEW_KEY,
} from '../../src/client/panel/change-preference.ts'
import type { ChangeEntry } from '../../src/shared/git.ts'
import { createConfigForm } from '../support/fake-ctx.ts'
import { createStatus, STATUS } from '../support/fixtures.ts'
import type { TestComponent, TestElement } from '../support/types.ts'
import type { MountedGit } from '../support/ui-panel.ts'
import {
  buttonByLabel,
  buttonByText,
  buttonInside,
  collectElements,
  commitCard,
  createMemoryStorage,
  deferred,
  dispatchDocumentPointerdown,
  disposeUiLifetimes,
  elementText,
  escapeKeydown,
  fileOpenButton,
  finishMotion,
  hasClass,
  isElement,
  loadUiPanel,
  mountGit,
  openCommitDetails,
  workspaceSection,
} from '../support/ui-panel.ts'

afterEach(disposeUiLifetimes)

await loadUiPanel()

/** Stand-in for the host's file-type glyph; it draws the path it was given. */
const HostFileTypeIcon: TestComponent = (props) =>
  createElement('svg', { 'data-file-type': props.path })

/** The Workspace section header that carries the view menu. */
function workspaceHeader(mounted: MountedGit): TestElement {
  const section = mounted.harness.findAll(
    (element) => element.props?.['data-section'] === 'workspace',
  )[0]
  assert.ok(section, 'no Workspace section rendered')
  const header = section.children.find(isElement)
  assert.ok(header, 'the Workspace section renders no header')
  return header
}

/** Every rendered changed-file row, optionally one path. */
function fileRows(mounted: MountedGit, title?: string): TestElement[] {
  return mounted.harness.findAll(
    (element) =>
      hasClass(element, 'dshgg-fileRow') && (title === undefined || element.props.title === title),
  )
}

/** Every rendered folder row. */
function folderRows(mounted: MountedGit): TestElement[] {
  return mounted.harness.findAll((element) => hasClass(element, 'dshgg-folderRow'))
}

/** The Workspace header's Source Control menu trigger. */
function viewTrigger(mounted: MountedGit): TestElement {
  return buttonInside(workspaceHeader(mounted), 'menu.more')
}

/** Items of the open Workspace Source Control menu. */
function viewItems(mounted: MountedGit): TestElement[] {
  return mounted.harness.findAll(
    (element) => element.type === 'button' && element.props.role === 'menuitemradio',
  )
}

/** Labels of the open Workspace Source Control menu's view choices. */
function viewLabels(mounted: MountedGit): string[] {
  return viewItems(mounted).map((item) => elementText(item))
}

/** The View & Sort row that expands the menu's view choices. */
function viewSubmenu(mounted: MountedGit): TestElement {
  const [row] = mounted.harness.findAll(
    (element) =>
      element.type === 'button' &&
      hasClass(element, 'dshgg-menuDisclosure') &&
      elementText(element) === 'scm.viewSort',
  )
  assert.ok(row, 'no View & Sort row in the open menu')
  return row
}

/** Open the Workspace header's Source Control menu. */
async function openViewMenu(mounted: MountedGit): Promise<void> {
  mounted.harness.click(viewTrigger(mounted))
  await mounted.harness.flush()
}

/** Open the Source Control menu and expand its View & Sort choices. */
async function openViewSubmenu(mounted: MountedGit): Promise<void> {
  await openViewMenu(mounted)
  // Closing the menu unmounts its rows, so a reopened submenu starts collapsed;
  // checking the committed state keeps this helper idempotent.
  if (viewSubmenu(mounted).props['aria-expanded'] === true) return
  mounted.harness.click(viewSubmenu(mounted))
  await mounted.harness.flush()
}

/** Choose one file view from the Workspace header's Source Control menu. */
async function chooseView(
  mounted: MountedGit,
  label: 'scm.viewAsList' | 'scm.viewAsTree',
): Promise<void> {
  await openViewSubmenu(mounted)
  const [item] = viewItems(mounted).filter((element) => elementText(element) === label)
  assert.ok(item, `no view menu item labelled "${label}"`)
  mounted.harness.click(item)
  await mounted.harness.flush()
}

/** Indexes of the open menu's items that carry a check glyph. */
function markedItems(mounted: MountedGit): number[] {
  return viewItems(mounted)
    .map((item, index) =>
      collectElements(item, (element) => element.type === 'svg').length > 0 ? index : -1,
    )
    .filter((index) => index >= 0)
}

test('the change lists and commit details draw the host file-type icon for every file', async () => {
  const mounted = await mountGit({
    hostModules: {
      '@deepseek-ai/dsh-client-ui-primitives': { FileTypeIcon: HostFileTypeIcon },
    },
  })
  const fileRows = (): TestElement[] =>
    mounted.harness.findAll((element) =>
      String(element.props?.className ?? '').includes('dshgg-fileRow'),
    )
  const glyphs = (rows: TestElement[]): string[] =>
    collectElements(rows, (element) => element.props['data-file-type'] !== undefined).map(
      (element) => String(element.props['data-file-type']),
    )
  const lists = fileRows()
  assert.equal(lists.length, 4)
  assert.deepEqual(
    glyphs(lists).sort(),
    ['README.md', 'merge.txt', 'src/app.js', 'src/app.js'],
    'every change-list row passes its path to the host icon',
  )
  await openCommitDetails(mounted)
  assert.equal(fileRows().length, 8, 'the underlay change rows stay mounted beneath the card')
  const details = collectElements(commitCard(mounted.harness), (element) =>
    hasClass(element, 'dshgg-fileRow'),
  )
  assert.equal(details.length, 4)
  assert.deepEqual(
    glyphs(details).sort(),
    ['docs/gone.md', 'src/added.js', 'src/app.js', 'src/renamed.js'],
    'every details row passes its path to the host icon',
  )
  await mounted.harness.dispose()
})

test('the workspace groups indent their rows one nesting level', async () => {
  const mounted = await mountGit()
  const rows = mounted.harness.findAll((element) => hasClass(element, 'dshgg-fileRow'))
  assert.equal(rows.length, 4, 'the three change groups render one row per file')
  for (const [index, row] of rows.entries()) {
    assert.equal(
      row.props.style?.paddingLeft,
      '20px',
      `change row ${index} sits one level below the Workspace header`,
    )
  }
  await mounted.harness.dispose()
})

test('every flat file row puts its status letter at the row end', async () => {
  const mounted = await mountGit()
  const fileRows = (scope?: TestElement): TestElement[] =>
    scope === undefined
      ? mounted.harness.findAll((element) => hasClass(element, 'dshgg-fileRow'))
      : collectElements(scope, (element) => hasClass(element, 'dshgg-fileRow'))
  const assertStatusTrails = (row: TestElement, label: string): TestElement => {
    const children = row.children.filter(isElement)
    const first = children[0]
    assert.ok(first, `${label} renders element children`)
    assert.ok(hasClass(first, 'dshgg-fileOpen'), `${label} starts with its selection button`)
    const open = first
    const openChildren = open.children.filter(isElement)
    const firstOpenChild = openChildren[0]
    assert.ok(
      firstOpenChild && hasClass(firstOpenChild, 'dshgg-rowIcon'),
      `${label} starts its selection content with the file icon`,
    )
    assert.equal(
      collectElements(open, (element) => element.type === 'button').length,
      1,
      `${label} keeps its action buttons outside the selection button`,
    )
    assert.equal(row.props.role, undefined, `${label} is not a second button role`)
    assert.equal(row.props.tabIndex, undefined, `${label} is not a keyboard focus stop`)
    assert.equal(row.props['aria-label'], undefined, `${label} names its selection button`)
    const last = children[children.length - 1]
    assert.ok(last, `${label} renders a final element`)
    assert.ok(hasClass(last, 'dshgg-status'), `${label} ends with its status letter`)
    const actions = children.findIndex((child) => hasClass(child, 'dshgg-fileActions'))
    assert.ok(actions >= 0, `${label} renders its action slot`)
    assert.ok(actions < children.length - 1, `${label} keeps its actions before the status letter`)
    assert.ok(actions > 0, `${label} keeps its actions as siblings of the selection button`)
    return last
  }

  const rows = fileRows()
  assert.equal(rows.length, 4, 'the three change groups render one row per file')
  for (const [index, row] of rows.entries()) {
    const status = assertStatusTrails(row, `change row ${index}`)
    assert.equal(
      status.props['data-status'],
      elementText(status),
      `change row ${index} keeps its status letter in the data attribute and the text`,
    )
  }

  await openCommitDetails(mounted)
  const details = fileRows(commitCard(mounted.harness))
  assert.equal(details.length, 4, 'the commit details list one row per file')
  for (const [index, row] of details.entries()) {
    const status = assertStatusTrails(row, `details row ${index}`)
    assert.equal(
      status.props['data-status'],
      elementText(status),
      `details row ${index} keeps its status letter in the data attribute and the text`,
    )
  }
  const app = details.find((row) => row.props.title === 'src/app.js')
  assert.ok(app, 'the modified app.js details row is rendered')
  const appStatus = assertStatusTrails(app, 'the app.js details row')
  assert.equal(appStatus.props['data-status'], 'M')
  assert.equal(elementText(appStatus), 'M')
  await mounted.harness.dispose()
})

test('change rows separate the selection button from their inline action controls', async () => {
  const mounted = await mountGit()
  const unstaged = fileRows(mounted, 'src/app.js').at(-1)
  assert.ok(unstaged, 'the unstaged file row is missing')
  assert.equal(unstaged.props.role, undefined, 'the row container has no button role')
  assert.equal(unstaged.props.tabIndex, undefined, 'the row container is not a keyboard focus stop')
  assert.equal(unstaged.props['aria-label'], undefined, 'the row container carries no name')
  assert.equal(unstaged.props.title, 'src/app.js', 'the row keeps its path tooltip')
  const open = fileOpenButton(unstaged)
  assert.equal(open.type, 'button', 'the selection control is a native button')
  assert.equal(open.props.type, 'button', 'the selection control is a plain non-submit button')
  assert.equal(open.props['aria-label'], 'status.modified src/app.js')
  assert.equal(
    collectElements(open, (element) => element.type === 'button').length,
    1,
    'the selection button contains no nested button',
  )
  const stage = buttonInside(unstaged, 'actions.stage')
  const discard = buttonInside(unstaged, 'actions.discard')
  assert.equal(
    collectElements(open, (element) => element === stage).length,
    0,
    'Stage is a sibling of the selection button',
  )
  assert.equal(
    collectElements(open, (element) => element === discard).length,
    0,
    'Discard is a sibling of the selection button',
  )
  const actions = unstaged.children
    .filter(isElement)
    .find((child) => hasClass(child, 'dshgg-fileActions'))
  assert.ok(actions, 'the row renders its action strip')
  assert.ok(actions.children.includes(stage), 'Stage sits directly in the action strip')
  assert.ok(actions.children.includes(discard), 'Discard sits directly in the action strip')
  const staged = fileRows(mounted, 'src/app.js')[0]
  assert.ok(staged, 'the staged file row is missing')
  const stagedOpen = fileOpenButton(staged)
  const unstage = buttonInside(staged, 'actions.unstage')
  assert.equal(
    collectElements(stagedOpen, (element) => element === unstage).length,
    0,
    'Unstage is a sibling of the selection button',
  )
  await mounted.harness.dispose()
})

test('row selection and inline action controls keep independent activation', async () => {
  const mounted = await mountGit()
  const row = fileRows(mounted, 'src/app.js').at(-1)
  assert.ok(row, 'the unstaged file row is missing')
  const stage = buttonInside(row, 'actions.stage')
  for (const key of ['Enter', ' ']) {
    let prevented = false
    mounted.harness.keydown(stage, {
      key,
      preventDefault: () => {
        prevented = true
      },
    })
    await mounted.harness.flush()
    assert.equal(prevented, false, `keydown ${JSON.stringify(key)} on an action is not hijacked`)
    assert.equal(
      mounted.openedTabs.length,
      0,
      `keydown ${JSON.stringify(key)} on an action opens no diff`,
    )
  }
  assert.equal(
    mounted.calls.filter((call) => call.op === 'stage').length,
    0,
    'jsdom does not synthesize the native button click; Chromium covers that path',
  )
  mounted.harness.click(stage)
  await mounted.harness.flush()
  assert.deepEqual(mounted.calls.find((call) => call.op === 'stage')?.entries, [
    { path: 'src/app.js' },
  ])
  assert.equal(mounted.openedTabs.length, 0, 'clicking an inline action opens no diff')

  const refreshed = fileRows(mounted, 'src/app.js').at(-1)
  assert.ok(refreshed, 'the refreshed unstaged row is missing')
  mounted.harness.click(fileOpenButton(refreshed))
  await mounted.harness.flush()
  assert.equal(mounted.openedTabs.length, 1, 'clicking the selection button opens its diff')
  assert.equal(mounted.openedTabs[0]?.options.params.path, 'src/app.js')
  assert.equal(mounted.openedTabs[0]?.options.params.staged, false)

  const second = fileRows(mounted, 'src/app.js').at(-1)
  assert.ok(second, 'the unstaged row stays available')
  mounted.harness.click(second)
  await mounted.harness.flush()
  assert.equal(mounted.openedTabs.length, 2, 'clicking the row surface also opens its diff')
  await mounted.harness.dispose()
})

test('a busy operation disables inline actions but keeps the selection button usable', async () => {
  const gate = deferred()
  const mounted = await mountGit({ pending: { op: 'stage', until: gate.promise } })
  const row = fileRows(mounted, 'src/app.js').at(-1)
  assert.ok(row, 'the unstaged file row is missing')
  mounted.harness.click(buttonInside(row, 'actions.stage'))
  await mounted.harness.flush()
  const busyRow = fileRows(mounted, 'src/app.js').at(-1)
  assert.ok(busyRow, 'the row stays rendered while the write runs')
  const busyStage = buttonInside(busyRow, 'actions.stage')
  assert.equal(busyStage.props.disabled, true, 'the inline action is disabled while busy')
  mounted.harness.click(busyStage)
  await mounted.harness.flush()
  assert.equal(
    mounted.calls.filter((call) => call.op === 'stage').length,
    1,
    'clicking a disabled action starts no second write',
  )
  assert.equal(mounted.openedTabs.length, 0, 'the disabled action opens no diff')
  const open = fileOpenButton(busyRow)
  assert.equal(open.props.disabled, false, 'the selection button stays enabled while busy')
  mounted.harness.click(open)
  await mounted.harness.flush()
  assert.equal(mounted.openedTabs.length, 1, 'the selection button still opens the diff while busy')
  assert.equal(mounted.openedTabs[0]?.options.params.path, 'src/app.js')
  gate.release()
  await mounted.harness.flush()
  await mounted.harness.dispose()
})

test('the change lists and commit details keep the plain icon without a usable host icon', async () => {
  const mounted = await mountGit()
  const plainIcons = (scope?: TestElement): number => {
    const icons =
      scope === undefined
        ? mounted.harness.findAll((element) => hasClass(element, 'dshgg-rowIcon'))
        : collectElements(scope, (element) => hasClass(element, 'dshgg-rowIcon'))
    return icons.flatMap((icon) =>
      collectElements(
        icon,
        (element) => element.type === 'svg' && element.props.viewBox === '0 0 16 16',
      ),
    ).length
  }
  assert.equal(
    plainIcons(workspaceSection(mounted)),
    4,
    'every change-list row falls back to the document icon',
  )
  await openCommitDetails(mounted)
  assert.equal(
    plainIcons(commitCard(mounted.harness)),
    4,
    'every details row falls back to the document icon',
  )
  await mounted.harness.dispose()
})

test('a clean repository shows the clean text without a check icon', async () => {
  const mounted = await mountGit({ status: createStatus({ files: [] }) })
  const clean = mounted.harness.findAll((element) => hasClass(element, 'dshgg-clean'))[0]
  assert.ok(clean, 'no clean-workspace state rendered')
  assert.match(elementText(clean), /clean\.title/)
  assert.match(elementText(clean), /clean\.desc/)
  assert.equal(
    collectElements(clean, (element) => element.type === 'svg').length,
    0,
    'the clean state carries no icon',
  )
  assert.equal(
    mounted.harness.findAll((element) =>
      String(element.props?.className ?? '').includes('dshgg-cleanIcon'),
    ).length,
    0,
  )
  await mounted.harness.dispose()
})

test('a conflicted file is listed directly under merge changes', async () => {
  const status = createStatus({
    files: [
      {
        kind: 'unmerged',
        x: 'U',
        y: 'U',
        path: 'src/deep/conflicted.txt',
        conflict: true,
        untracked: false,
      },
    ],
  })
  const mounted = await mountGit({ status })
  const text = mounted.harness.text()
  assert.match(text, /sections\.merge/)
  assert.match(text, /conflicted\.txt/)
  assert.match(text, /src\/deep/)
  assert.match(text, /!/)
  assert.equal(
    mounted.harness.findAll((element) =>
      String(element.props?.className ?? '').includes('dshgg-folderRow'),
    ).length,
    0,
    'no folder rows are rendered',
  )
})

test('nested changed files stay in one flat path-sorted layer', async () => {
  const modified = (path: string): ChangeEntry => ({
    kind: 'ordinary',
    x: '.',
    y: 'M',
    path,
    conflict: false,
    untracked: false,
  })
  const status = createStatus({
    files: [
      modified('src/z/deep.js'),
      modified('src/a.js'),
      modified('docs/readme.md'),
      modified('a10.js'),
      modified('a2.js'),
    ],
  })
  const mounted = await mountGit({ status })
  const fileRows = mounted.harness.findAll((element) =>
    String(element.props?.className ?? '').includes('dshgg-fileRow'),
  )
  assert.deepEqual(
    fileRows.map((row) => row.props.title),
    ['a2.js', 'a10.js', 'docs/readme.md', 'src/a.js', 'src/z/deep.js'],
    'one row per file in path order, with no folder rows between them',
  )
  assert.equal(
    mounted.harness.findAll((element) =>
      String(element.props?.className ?? '').includes('dshgg-folderRow'),
    ).length,
    0,
  )
  const texts = fileRows.map(elementText)
  const readmeRowText = texts[2]
  const deepRowText = texts[4]
  assert.ok(readmeRowText, 'the docs file row rendered no text')
  assert.ok(deepRowText, 'the nested file row rendered no text')
  assert.ok(
    readmeRowText.includes('readme.md') && readmeRowText.includes('docs'),
    'the row shows the file name and its parent directory',
  )
  assert.ok(
    deepRowText.includes('deep.js') && deepRowText.includes('src/z'),
    'a nested file keeps its whole parent path on one line',
  )
  for (const row of fileRows)
    assert.equal(
      row.props.style?.paddingLeft,
      '20px',
      'a flat row takes the group nesting inset but no folder indentation',
    )
  await mounted.harness.dispose()
})

test('row actions stage and unstage through the Host', async () => {
  const mounted = await mountGit()
  const rows = mounted.harness.findAll(
    (element) =>
      String(element.props?.className ?? '').includes('dshgg-fileRow') &&
      element.props?.title === 'src/app.js',
  )
  assert.equal(rows.length, 2, 'the file appears staged and again unstaged')
  const stagedRow = rows[0]
  const unstagedRow = rows[1]
  assert.ok(stagedRow, 'the staged file row is missing')
  assert.ok(unstagedRow, 'the unstaged file row is missing')
  mounted.harness.click(buttonInside(unstagedRow, 'actions.stage'))
  await mounted.harness.flush()
  const stageCall = mounted.calls.find((call) => call.op === 'stage')
  assert.deepEqual(stageCall?.entries, [{ path: 'src/app.js' }])
  mounted.harness.click(buttonInside(stagedRow, 'actions.unstage'))
  await mounted.harness.flush()
  const unstageCall = mounted.calls.find((call) => call.op === 'unstage')
  assert.deepEqual(unstageCall?.entries, [{ path: 'src/app.js' }])
  await mounted.harness.dispose()
})

test('row actions carry rename sources for stage, unstage and discard', async () => {
  const status = createStatus({
    files: [
      {
        kind: 'renamed',
        x: 'R',
        y: 'M',
        path: 'src/new.js',
        origPath: 'src/old.js',
        conflict: false,
        untracked: false,
      },
    ],
  })
  const mounted = await mountGit({ status })
  const rows = fileRows(mounted, 'src/old.js → src/new.js')
  assert.equal(rows.length, 2, 'the renamed file appears staged and unstaged')
  const stagedRow = rows[0]
  const changedRow = rows[1]
  assert.ok(stagedRow)
  assert.ok(changedRow)
  assert.equal(
    fileOpenButton(stagedRow).props['aria-label'],
    'status.renamed src/new.js',
    'the staged rename selection button names the new path and status',
  )
  assert.equal(
    fileOpenButton(changedRow).props['aria-label'],
    'status.modified src/new.js',
    'the unstaged rename selection button names the new path and status',
  )

  mounted.harness.click(buttonInside(changedRow, 'actions.stage'))
  await mounted.harness.flush()
  assert.deepEqual(mounted.calls.find((call) => call.op === 'stage')?.entries, [
    { path: 'src/new.js', origPath: 'src/old.js' },
  ])

  mounted.harness.click(buttonInside(stagedRow, 'actions.unstage'))
  await mounted.harness.flush()
  assert.deepEqual(mounted.calls.find((call) => call.op === 'unstage')?.entries, [
    { path: 'src/new.js', origPath: 'src/old.js' },
  ])

  mounted.harness.click(buttonInside(changedRow, 'actions.discard'))
  await mounted.harness.flush()
  assert.equal(mounted.calls.filter((call) => call.op === 'discard').length, 0)
  mounted.harness.click(buttonByText(mounted.harness, 'confirm.discard'))
  await mounted.harness.flush()
  const discard = mounted.calls.find((call) => call.op === 'discard')
  assert.equal(discard?.side, 'worktree')
  assert.deepEqual(discard?.entries, [
    { path: 'src/new.js', origPath: 'src/old.js', untracked: false },
  ])
  await mounted.harness.dispose()
})

test('discarding all sends one worktree batch with rename sources and refreshes after a partial failure', async () => {
  const status = createStatus({
    files: [
      {
        kind: 'ordinary',
        x: 'M',
        y: 'M',
        path: 'src/app.js',
        conflict: false,
        untracked: false,
      },
      {
        kind: 'renamed',
        x: 'R',
        y: 'M',
        path: 'src/new.js',
        origPath: 'src/old.js',
        conflict: false,
        untracked: false,
      },
      {
        kind: 'untracked',
        x: '?',
        y: '?',
        path: 'README.md',
        conflict: false,
        untracked: true,
      },
    ],
  })
  const mounted = await mountGit({
    status,
    failOp: 'discard',
    failCode: 'discard-partial',
  })
  const statusReads = mounted.calls.filter((call) => call.op === 'status').length
  mounted.harness.click(buttonByLabel(mounted.harness, 'actions.discardAll'))
  await mounted.harness.flush()
  assert.equal(mounted.calls.filter((call) => call.op === 'discard').length, 0)
  assert.match(mounted.harness.text(), /confirm\.discardAllTitle/)
  mounted.harness.click(buttonByText(mounted.harness, 'confirm.discardAll'))
  await mounted.harness.flush()
  const discard = mounted.calls.find((call) => call.op === 'discard')
  assert.equal(discard?.side, 'worktree')
  const entries = discard?.entries
  assert.ok(entries)
  assert.equal(entries.length, 3)
  assert.deepEqual(
    entries.find((entry) => entry.path === 'src/app.js'),
    { path: 'src/app.js', untracked: false },
  )
  assert.deepEqual(
    entries.find((entry) => entry.path === 'src/new.js'),
    { path: 'src/new.js', origPath: 'src/old.js', untracked: false },
  )
  assert.deepEqual(
    entries.find((entry) => entry.path === 'README.md'),
    { path: 'README.md', untracked: true },
  )
  assert.ok(
    mounted.calls.filter((call) => call.op === 'status').length > statusReads,
    'a partially failed discard refreshes the visible status',
  )
  assert.ok(
    mounted.components.notifications.some(
      (notification) => !notification.success && notification.text === 'error.discardPartial',
    ),
    'the partial failure is reported',
  )
  await mounted.harness.dispose()
})

test('the Workspace header carries the Source Control menu and its View & Sort choices', async () => {
  const mounted = await mountGit()
  const callsBefore = mounted.calls.length
  assert.equal(viewItems(mounted).length, 0, 'the menu starts closed')
  assert.equal(viewTrigger(mounted).props['aria-label'], 'menu.more')
  assert.equal(viewTrigger(mounted).props.title, 'menu.more', 'the trigger names more actions')
  assert.equal(viewTrigger(mounted).props['aria-expanded'], false)
  await openViewMenu(mounted)
  assert.equal(viewTrigger(mounted).props['aria-haspopup'], 'menu')
  assert.equal(viewTrigger(mounted).props['aria-expanded'], true)
  const [workspaceMenu] = mounted.harness.findAll((element) => hasClass(element, 'dshgg-menu'))
  assert.ok(workspaceMenu, 'the Source Control menu draws its popup')
  assert.ok(
    hasClass(workspaceMenu, 'dshgg-panelMenu') && hasClass(workspaceMenu, 'dshgg-scmMenu'),
    'the Workspace menu uses the shared Source Control popup surface',
  )
  assert.equal(
    mounted.harness.findAll((element) => element.props.role === 'menu').length,
    1,
    'the Workspace menu draws one popup',
  )
  const submenu = viewSubmenu(mounted)
  assert.equal(submenu.props['aria-expanded'], false, 'the View & Sort group starts collapsed')
  assert.equal(viewItems(mounted).length, 0, 'the top level lists only the View & Sort row')
  mounted.harness.click(submenu)
  await mounted.harness.flush()
  assert.equal(viewSubmenu(mounted).props['aria-expanded'], true)
  assert.deepEqual(viewLabels(mounted), [
    'scm.viewAsTree',
    'scm.viewAsList',
    'scm.sortName',
    'scm.sortPath',
    'scm.sortStatus',
  ])
  assert.deepEqual(markedItems(mounted), [1, 3], 'the view and order in effect carry check marks')
  for (const item of viewItems(mounted)) {
    assert.equal(item.props.role, 'menuitemradio', 'a view is one choice of a radio group')
    assert.equal(
      item.props.disabled ?? false,
      false,
      'the view in effect stays selectable so choosing it only closes the menu',
    )
  }
  for (const operation of ['branches', 'tags', 'stashes', 'remotes']) {
    assert.ok(
      mounted.calls.slice(callsBefore).some((call) => call.op === operation),
      `opening the Source Control menu reads ${operation}`,
    )
  }
  assert.equal(
    mounted.menu.opens.length,
    0,
    'the Workspace menu does not use the host context menu',
  )
  mounted.harness.click(viewItems(mounted)[0])
  await mounted.harness.flush()
  assert.equal(viewItems(mounted).length, 0, 'choosing a view closes the menu')
  assert.equal(
    mounted.harness.findAll((element) => hasClass(element, 'dshgg-menuDisclosure')).length,
    0,
    'choosing a view closes the whole menu',
  )
  await openViewSubmenu(mounted)
  assert.deepEqual(markedItems(mounted), [0, 3], 'the menu marks the view now in effect')
  await mounted.harness.dispose()
})

test('the trigger and the View & Sort row toggle, and Escape or an outside pointerdown closes the menu', async () => {
  const mounted = await mountGit()
  await openViewSubmenu(mounted)
  assert.equal(viewItems(mounted).length, 5)
  const callsAfterOpen = mounted.calls.length
  const closed = escapeKeydown()
  await mounted.harness.flush()
  assert.equal(viewItems(mounted).length, 0, 'Escape closes the menu')
  assert.equal(
    mounted.harness.findAll((element) => hasClass(element, 'dshgg-menuDisclosure')).length,
    0,
    'Escape closes the submenu too',
  )
  assert.equal(closed.prevented, false, 'the menu does not consume the key')
  assert.equal(mounted.calls.length, callsAfterOpen, 'closing the menu runs no Git operation')
  await openViewSubmenu(mounted)
  mounted.harness.click(viewTrigger(mounted))
  await mounted.harness.flush()
  assert.equal(viewItems(mounted).length, 0, 'the trigger closes the menu again')
  await openViewSubmenu(mounted)
  assert.equal(viewItems(mounted).length, 5)
  mounted.harness.click(viewSubmenu(mounted))
  await mounted.harness.flush()
  assert.equal(viewItems(mounted).length, 0, 'the View & Sort row collapses the group')
  assert.equal(viewTrigger(mounted).props['aria-expanded'], true, 'the menu itself stays open')
  const callsBeforeClose = mounted.calls.length
  dispatchDocumentPointerdown({})
  await mounted.harness.flush()
  assert.equal(viewItems(mounted).length, 0, 'an outside pointerdown closes the menu')
  assert.equal(mounted.calls.length, callsBeforeClose, 'closing the menu runs no Git operation')
  await mounted.harness.dispose()
})

test('one Escape dismisses the Workspace menu, not a card opened over it', async () => {
  const mounted = await mountGit()
  await openViewMenu(mounted)
  await openCommitDetails(mounted)
  assert.equal(viewTrigger(mounted).props['aria-expanded'], true)
  assert.deepEqual(escapeKeydown(), { prevented: false, stopped: false })
  await mounted.harness.flush()
  assert.equal(viewTrigger(mounted).props['aria-expanded'], false)
  assert.ok(commitCard(mounted.harness))
  assert.deepEqual(escapeKeydown(), { prevented: true, stopped: true })
  await finishMotion(mounted.harness)
  assert.equal(
    mounted.harness.findAll((element) => hasClass(element, 'dshgg-commitMotion')).length,
    0,
  )
})

test('a running Git operation keeps the view menu selectable', async () => {
  let release!: () => void
  const pending = new Promise<void>((resolve) => {
    release = resolve
  })
  const mounted = await mountGit({ pending: { op: 'stage', until: pending } })
  const unstaged = fileRows(mounted, 'src/app.js').at(-1)
  assert.ok(unstaged, 'the unstaged file row is missing')
  mounted.harness.click(buttonInside(unstaged, 'actions.stage'))
  await mounted.harness.flush()
  assert.equal(mounted.calls.filter((call) => call.op === 'stage').length, 1)
  const busyRow = fileRows(mounted, 'src/app.js').at(-1)
  assert.ok(busyRow, 'the unstaged file row is missing while the operation runs')
  assert.equal(
    buttonInside(busyRow, 'actions.stage').props.disabled,
    true,
    'the running operation disables the row actions',
  )
  await openViewSubmenu(mounted)
  for (const item of viewItems(mounted))
    assert.equal(item.props.disabled ?? false, false, 'a view command never waits for Git')
  mounted.harness.click(viewItems(mounted)[0])
  await mounted.harness.flush()
  assert.deepEqual(
    folderRows(mounted).map((row) => elementText(row)),
    ['src', 'src'],
    'the tree view applies to every group while the operation runs',
  )
  release()
  await mounted.harness.flush()
  await mounted.harness.dispose()
})

test('a running write serializes every action behind the busy lock', async () => {
  const gate = deferred()
  const mounted = await mountGit({ pending: { op: 'stage', until: gate.promise } })
  const stage = async (path: string): Promise<void> => {
    const row = fileRows(mounted, path).at(-1)
    assert.ok(row, `no file row rendered for ${path}`)
    mounted.harness.click(buttonInside(row, 'actions.stage'))
    await mounted.harness.flush()
  }
  await stage('src/app.js')
  assert.equal(mounted.calls.filter((call) => call.op === 'stage').length, 1)
  await stage('README.md')
  assert.equal(
    mounted.calls.filter((call) => call.op === 'stage').length,
    1,
    'a second action clicked while the first runs starts no Host write',
  )
  gate.release()
  await mounted.harness.flush()
  await mounted.harness.flush()
  await stage('README.md')
  assert.equal(
    mounted.calls.filter((call) => call.op === 'stage').length,
    2,
    'the next action runs after the busy lock is released',
  )
  assert.deepEqual(mounted.calls.filter((call) => call.op === 'stage').at(-1)?.entries, [
    { path: 'README.md' },
  ])
  await mounted.harness.dispose()
})

test('the tree view groups every change group into folders', async () => {
  const mounted = await mountGit()
  await chooseView(mounted, 'scm.viewAsTree')
  const folders = folderRows(mounted)
  assert.deepEqual(
    folders.map((row) => elementText(row)),
    ['src', 'src'],
    'the staged and the unstaged group each draw their own src folder',
  )
  assert.equal(fileRows(mounted).length, 4, 'every changed file keeps one row in the tree')
  assert.equal(
    fileRows(mounted, 'src/app.js').length,
    2,
    'a partially staged file stays in both groups',
  )
  for (const folder of folders) {
    assert.equal(folder.props.role, 'button', 'a change-group folder is a disclosure control')
    assert.equal(folder.props.tabIndex, 0, 'a folder row takes keyboard focus')
    assert.equal(folder.props['aria-expanded'], true, 'folders start expanded')
    assert.equal(
      folder.props.style?.paddingLeft,
      '20px',
      'a root folder takes only the group nesting inset',
    )
  }
  for (const row of fileRows(mounted, 'src/app.js')) {
    assert.equal(
      row.props.style?.paddingLeft,
      '34px',
      'a file below a folder is one indentation step deeper',
    )
    assert.ok(!elementText(row).includes('src'), 'the folder row carries the directory in the tree')
    const [status] = collectElements(row, (element) => hasClass(element, 'dshgg-status'))
    assert.ok(status, 'a tree file row keeps its status letter')
    assert.equal(elementText(status), status.props['data-status'])
  }
  for (const row of [...fileRows(mounted, 'README.md'), ...fileRows(mounted, 'merge.txt')]) {
    assert.equal(row.props.style?.paddingLeft, '20px', 'a root-level file stays at folder depth')
  }
  await mounted.harness.dispose()
})

test('a folder row hides only its own group and the tree state survives the list', async () => {
  const mounted = await mountGit()
  await chooseView(mounted, 'scm.viewAsTree')
  const stagedFolder = folderRows(mounted)[0]
  assert.ok(stagedFolder, 'the staged group renders no folder row')
  mounted.harness.click(stagedFolder)
  await mounted.harness.flush()
  const collapsed = folderRows(mounted)
  assert.equal(collapsed[0]?.props['aria-expanded'], false, 'the clicked folder collapses')
  assert.equal(collapsed[1]?.props['aria-expanded'], true, 'the other group keeps its folder open')
  assert.equal(fileRows(mounted, 'src/app.js').length, 1, 'only the staged subtree is hidden')
  mounted.harness.keydown(collapsed[0], { key: 'Enter' })
  await mounted.harness.flush()
  assert.equal(
    folderRows(mounted)[0]?.props['aria-expanded'],
    true,
    'Enter expands the folder again',
  )
  mounted.harness.click(folderRows(mounted)[0])
  await mounted.harness.flush()
  await chooseView(mounted, 'scm.viewAsList')
  assert.equal(folderRows(mounted).length, 0, 'the flat list renders no folder row')
  assert.equal(fileRows(mounted).length, 4, 'the flat list keeps one row per file')
  const [flatApp] = fileRows(mounted, 'src/app.js')
  assert.ok(flatApp, 'the flat list lost the staged file row')
  assert.ok(elementText(flatApp).includes('src'), 'the flat list shows the directory again')
  await chooseView(mounted, 'scm.viewAsTree')
  const restored = folderRows(mounted)
  assert.equal(restored[0]?.props['aria-expanded'], false, 'the collapsed folder stays collapsed')
  assert.equal(restored[1]?.props['aria-expanded'], true)
  assert.equal(fileRows(mounted, 'src/app.js').length, 1)
  await mounted.harness.dispose()
})

test('the chosen view and folder states survive a status refresh', async () => {
  const refreshed = createStatus({
    files: [
      ...STATUS.files,
      {
        kind: 'ordinary',
        x: '.',
        y: 'M',
        path: 'docs/notes.md',
        conflict: false,
        untracked: false,
      },
    ],
  })
  const mounted = await mountGit({ statusPages: [STATUS, refreshed] })
  await chooseView(mounted, 'scm.viewAsTree')
  mounted.harness.click(folderRows(mounted)[0])
  await mounted.harness.flush()
  const statusCalls = mounted.calls.filter((call) => call.op === 'status').length
  mounted.harness.click(buttonByLabel(mounted.harness, 'refresh'))
  await mounted.harness.flush()
  assert.ok(
    mounted.calls.filter((call) => call.op === 'status').length > statusCalls,
    'the refresh reads the status again',
  )
  const folders = folderRows(mounted)
  assert.deepEqual(
    folders.map((row) => elementText(row)),
    ['src', 'docs', 'src'],
    'the refreshed tree lists the new folder without leaving the tree view',
  )
  assert.equal(folders[0]?.props['aria-expanded'], false, 'the collapsed folder stays collapsed')
  assert.equal(folders[1]?.props['aria-expanded'], true)
  assert.equal(folders[2]?.props['aria-expanded'], true)
  assert.equal(fileRows(mounted, 'docs/notes.md').length, 1, 'the refreshed file is listed')
  assert.equal(fileRows(mounted, 'src/app.js').length, 1, 'the collapsed subtree stays hidden')
  await mounted.harness.dispose()
})

test('the chosen view survives a commit card opening and closing', async () => {
  const mounted = await mountGit()
  await chooseView(mounted, 'scm.viewAsTree')
  await openCommitDetails(mounted)
  mounted.harness.click(buttonByLabel(mounted.harness, 'commitDetails.back'))
  await finishMotion(mounted.harness)
  assert.deepEqual(
    folderRows(mounted).map((row) => elementText(row)),
    ['src', 'src'],
    'the change lists are still trees after returning from the details card',
  )
  const workspaceToggle = (): TestElement => {
    const [toggle] = collectElements(workspaceHeader(mounted), (element) =>
      hasClass(element, 'dshgg-sectionToggle'),
    )
    assert.ok(toggle, 'the Workspace header has no collapse toggle')
    return toggle
  }
  mounted.harness.click(workspaceToggle())
  await finishMotion(mounted.harness)
  assert.equal(workspaceToggle().props['aria-expanded'], false, 'the Workspace section collapses')
  assert.equal(folderRows(mounted).length, 0, 'a collapsed Workspace hides its rows')
  mounted.harness.click(workspaceToggle())
  await finishMotion(mounted.harness)
  assert.deepEqual(
    folderRows(mounted).map((row) => elementText(row)),
    ['src', 'src'],
    'the tree view survives collapsing and expanding the Workspace section',
  )
  await mounted.harness.dispose()
})

test('switching views runs no Git and opens no diff', async () => {
  const mounted = await mountGit()
  await openViewSubmenu(mounted)
  const callsBeforeTree = mounted.calls.length
  mounted.harness.click(viewItems(mounted)[0])
  await mounted.harness.flush()
  assert.equal(mounted.calls.length, callsBeforeTree, 'choosing the tree requests nothing')
  await openViewSubmenu(mounted)
  const callsBeforeList = mounted.calls.length
  mounted.harness.click(viewItems(mounted)[1])
  await mounted.harness.flush()
  assert.equal(mounted.calls.length, callsBeforeList, 'choosing the flat list requests nothing')
  assert.deepEqual(mounted.openedTabs, [], 'switching views opens no diff tab')
  await mounted.harness.dispose()
})

test('a clean workspace still offers both views', async () => {
  const mounted = await mountGit({ status: createStatus({ files: [] }) })
  await openViewSubmenu(mounted)
  const callsBefore = mounted.calls.length
  mounted.harness.click(viewItems(mounted)[0])
  await mounted.harness.flush()
  assert.equal(folderRows(mounted).length, 0)
  assert.equal(fileRows(mounted).length, 0)
  assert.match(elementText(workspaceHeader(mounted)), /sections\.workspace/)
  assert.match(mounted.harness.text(), /clean\.title/)
  assert.equal(
    mounted.calls.length,
    callsBefore,
    'choosing a view in a clean workspace requests nothing',
  )
  await openViewSubmenu(mounted)
  assert.deepEqual(viewLabels(mounted), [
    'scm.viewAsTree',
    'scm.viewAsList',
    'scm.sortName',
    'scm.sortPath',
    'scm.sortStatus',
  ])
  assert.deepEqual(markedItems(mounted), [0, 3], 'a clean workspace keeps the view it chose')
  await mounted.harness.dispose()
})

test('the chosen view is stored in the profile and read back when the panel opens again', async () => {
  const form = createConfigForm()
  const first = await mountGit({ preferenceForm: form })
  await chooseView(first, 'scm.viewAsTree')
  assert.ok(folderRows(first).length > 0, 'the tree renders folder rows')
  assert.deepEqual(
    (form.form.getSnapshot().value as { changes?: { view?: unknown } }).changes?.view,
    'tree',
    'the choice is stored in the profile',
  )
  await first.harness.dispose()

  const second = await mountGit({ preferenceForm: form })
  assert.ok(folderRows(second).length > 0, 'the reopened panel shows the tree again')
  assert.equal(fileRows(second, 'README.md').length, 1, 'the tree still lists the root-level file')
  await openViewSubmenu(second)
  assert.deepEqual(markedItems(second), [0, 3], 'the menu marks the stored tree view')
  await second.harness.dispose()
})

test('a stored view the plugin does not know opens the flat list', async () => {
  const mounted = await mountGit({
    preferenceForm: createConfigForm({
      value: { changes: { view: 'grid', sort: 'path' } },
      user: { changes: { view: 'grid' } },
    }),
  })
  assert.equal(folderRows(mounted).length, 0, 'an unknown value renders the flat list')
  await openViewSubmenu(mounted)
  assert.deepEqual(markedItems(mounted), [1, 3], 'the menu marks the flat list')
  await mounted.harness.dispose()
})

test('a view an earlier release kept in browser storage is imported into the profile once', async () => {
  const storage = createMemoryStorage()
  storage.setItem(LEGACY_CHANGE_VIEW_KEY, 'tree')
  storage.setItem(LEGACY_CHANGE_SORT_KEY, 'name')
  const form = createConfigForm()
  const mounted = await mountGit({ storage, preferenceForm: form })
  await mounted.harness.flush()
  assert.ok(folderRows(mounted).length > 0, 'the imported tree view is in effect')
  assert.deepEqual(
    (form.form.getSnapshot().value as { changes?: unknown }).changes,
    { view: 'tree', sort: 'name' },
    'the profile holds both imported choices',
  )
  assert.equal(storage.getItem(LEGACY_CHANGE_VIEW_KEY), null, 'the browser key is dropped')
  assert.equal(storage.getItem(LEGACY_CHANGE_SORT_KEY), null, 'the browser key is dropped')
  await mounted.harness.dispose()
})
