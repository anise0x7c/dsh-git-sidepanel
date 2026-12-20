/**
 * Repositories partition, view visibility, repository switching and the
 * guards that keep one repository's late answers and surfaces out of another.
 */
import assert from 'node:assert/strict'
import { afterEach, test } from 'node:test'
import type { RepositoriesResult, RepositoryEntry } from '../../src/shared/git.ts'
import { createConfigForm, translate } from '../support/fake-ctx.ts'
import { COMMIT_DETAILS, createRepo, createStatus, HISTORY, STATUS } from '../support/fixtures.ts'
import type { TestElement } from '../support/types.ts'
import {
  buttonByLabel,
  buttonByText,
  buttonInside,
  collectElements,
  commitBox,
  commitCard,
  createHarness,
  deferred,
  disposeUiLifetimes,
  elementText,
  finishMotion,
  floatingPanel,
  graphRows,
  hasClass,
  loadComponents,
  loadUiPanel,
  type MountedGit,
  mountGit,
  opCount,
  openCommitDetails,
  openDiscard,
  openOutput,
  openToolbarMenu,
  outputCard,
  repositoryRows,
  repositorySection,
  toolbarButton,
  workspaceSection,
} from '../support/ui-panel.ts'

afterEach(disposeUiLifetimes)

await loadUiPanel()

const REPO_A: RepositoryEntry = {
  repoId: 'repo-a',
  name: 'alpha',
  root: '/repo',
  relativePath: '',
  containsSession: true,
  kind: 'repository',
}
const REPO_B: RepositoryEntry = {
  repoId: 'repo-b',
  name: 'beta',
  root: '/repo/sub',
  relativePath: 'sub',
  containsSession: false,
  kind: 'repository',
}

function pages(...repositories: RepositoryEntry[][]): RepositoriesResult[] {
  return repositories.map((list) => ({
    sessionDirectory: '/repo',
    repositories: list,
    truncated: false,
  }))
}

function viewForm(views: { repositories: boolean; workspace: boolean; graph: boolean }) {
  const form = createConfigForm()
  const snapshot = form.form.getSnapshot()
  form.publish({
    ...snapshot,
    value: { ...(snapshot.value as Record<string, unknown>), views },
    user: { ...(snapshot.user as Record<string, unknown>), views },
    revision: (snapshot.revision ?? 0) + 1,
  })
  return form
}

function statusFor(
  branch: string,
  files: ReturnType<typeof createStatus>['files'],
  root = '/repo',
) {
  return createStatus({
    repo: createRepo({ root, cwd: root, branch }),
    files,
  })
}

function historyFor(subject: string): typeof HISTORY {
  const oid = 'c'.repeat(40)
  const base = HISTORY.commits[0]
  assert.ok(base)
  return {
    ...HISTORY,
    commits: [
      {
        ...base,
        oid,
        shortOid: 'ccccccc',
        subject,
        refs: '',
      },
    ],
    references: {
      current: { id: 'refs/heads/main', name: 'main', revision: oid },
      remote: null,
      base: null,
    },
  }
}

const STATUS_A = statusFor('feature-a', STATUS.files)
const STATUS_B = statusFor(
  'feature-b',
  [
    {
      kind: 'ordinary',
      x: '.',
      y: 'M',
      path: 'only-b.txt',
      conflict: false,
      untracked: false,
    },
  ],
  '/repo/sub',
)
const HISTORY_A = historyFor('Alpha commit')
const HISTORY_B = historyFor('Beta commit')

function lastCall(mounted: MountedGit, op: string): Record<string, unknown> | undefined {
  return mounted.calls.filter((call) => call.op === op).at(-1)
}

function menuItems(mounted: MountedGit): TestElement[] {
  return mounted.harness.findAll(
    (element) => element.type === 'button' && hasClass(element, 'dshgg-menuItem'),
  )
}

function toolbarItem(mounted: MountedGit, label: string): TestElement {
  const item = menuItems(mounted).find((candidate) => elementText(candidate) === label)
  assert.ok(item, `no toolbar menu item "${label}"`)
  return item
}

function repoRow(mounted: MountedGit, repoId: string): TestElement {
  const row = repositoryRows(mounted).find((candidate) =>
    elementText(candidate).includes(repoId === 'repo-a' ? 'alpha' : 'beta'),
  )
  assert.ok(row, `no repository row for ${repoId}`)
  return row
}

function repoName(mounted: MountedGit, repoId: string): string {
  const [name] = collectElements(repoRow(mounted, repoId), (element) =>
    hasClass(element, 'dshgg-fileName'),
  )
  assert.ok(name, `no repository name for ${repoId}`)
  return elementText(name)
}

function repoMenuButton(mounted: MountedGit, repoId: string): TestElement {
  return buttonInside(repoRow(mounted, repoId), 'repositories.menu')
}

function repoDisclosure(mounted: MountedGit, repoId: string): TestElement {
  const [button] = collectElements(
    repoRow(mounted, repoId),
    (element) => element.type === 'button' && hasClass(element, 'dshgg-disclosure'),
  )
  assert.ok(button, `no disclosure control for ${repoId}`)
  return button
}

function repoIconParts(row: TestElement): {
  icon: TestElement
  svg: TestElement
  path: TestElement
} {
  const [icon] = collectElements(row, (element) => hasClass(element, 'dshgg-rowIcon'))
  assert.ok(icon, 'every repository row keeps its leading icon slot')
  const [svg] = collectElements(icon, (element) => element.type === 'svg')
  assert.ok(svg, 'every repository icon slot renders one SVG glyph')
  const [path] = collectElements(svg, (element) => element.type === 'path')
  assert.ok(path, 'every repository glyph draws one Code OSS path')
  return { icon, svg, path }
}

function pane(mounted: MountedGit, which: 'dshgg-paneTop' | 'dshgg-paneBottom'): TestElement {
  const [paneElement] = mounted.harness.findAll((element) => hasClass(element, which))
  assert.ok(paneElement, `no ${which} pane rendered`)
  return paneElement
}

async function toggleToolbarView(mounted: MountedGit, label: string): Promise<void> {
  if (toolbarButton(mounted, 'menu.more').props['aria-expanded'] !== true) {
    await openToolbarMenu(mounted)
  }
  mounted.harness.click(toolbarItem(mounted, label))
  await mounted.harness.flush()
}

test('the toolbar menu offers the three view toggles in order and keeps them open while toggling', async () => {
  const mounted = await mountGit()
  await openToolbarMenu(mounted)
  assert.deepEqual(
    menuItems(mounted).map((item) => elementText(item)),
    ['sections.repositories', 'sections.workspace', 'sections.graph', 'menu.showOutput'],
  )
  assert.equal(toolbarItem(mounted, 'sections.repositories').props['aria-checked'], false)
  assert.equal(toolbarItem(mounted, 'sections.workspace').props['aria-checked'], true)
  assert.equal(toolbarItem(mounted, 'sections.graph').props['aria-checked'], true)
  assert.equal(toolbarItem(mounted, 'sections.repositories').props.role, 'menuitemradio')
  for (const item of menuItems(mounted)) {
    assert.equal(item.type, 'button')
    assert.notEqual(item.props.disabled, true)
  }
  const hiddenWrapper = mounted.harness.findAll(
    (element) => element.props['data-view-hidden'] === 'true',
  )
  assert.ok(
    hiddenWrapper.some((element) => hasClass(element, 'dshgg-repositoriesHidden')),
    'Repositories starts hidden',
  )

  mounted.harness.click(toolbarItem(mounted, 'sections.repositories'))
  await mounted.harness.flush()
  assert.equal(toolbarButton(mounted, 'menu.more').props['aria-expanded'], true)
  assert.equal(toolbarItem(mounted, 'sections.repositories').props['aria-checked'], true)
  assert.equal(
    mounted.harness.findAll((element) => hasClass(element, 'dshgg-repositoriesView')).length,
    1,
  )

  mounted.harness.click(toolbarItem(mounted, 'sections.workspace'))
  await mounted.harness.flush()
  assert.equal(toolbarButton(mounted, 'menu.more').props['aria-expanded'], true)
  assert.equal(toolbarItem(mounted, 'sections.workspace').props['aria-checked'], false)
  assert.equal(pane(mounted, 'dshgg-paneTop').props['data-view-hidden'], 'true')

  mounted.harness.click(toolbarItem(mounted, 'sections.graph'))
  await mounted.harness.flush()
  assert.equal(toolbarButton(mounted, 'menu.more').props['aria-expanded'], true)
  assert.equal(toolbarItem(mounted, 'sections.graph').props['aria-checked'], false)
  assert.equal(pane(mounted, 'dshgg-paneBottom').props['data-view-hidden'], 'true')
  assert.equal(
    mounted.harness.findAll((element) => hasClass(element, 'dshgg-splitter')).length,
    0,
    'no divider remains when both content partitions are hidden',
  )

  mounted.harness.click(toolbarItem(mounted, 'menu.showOutput'))
  await mounted.harness.flush()
  assert.equal(toolbarButton(mounted, 'menu.more').props['aria-expanded'], false)
  assert.ok(mounted.harness.findAll((element) => hasClass(element, 'dshgg-outputView')).length)
  await mounted.harness.dispose()
})

test('the layout keeps the fixed order and shows one partition full height without a divider', async () => {
  const mounted = await mountGit()
  const sections = (): string[] =>
    mounted.harness
      .findAll(
        (element) =>
          element.props['data-section'] !== undefined && element.props['data-depth'] === '0',
      )
      .map((section) => String(section.props['data-section']))
  assert.deepEqual(sections(), ['repositories', 'workspace', 'graph'])
  assert.equal(mounted.harness.findAll((element) => hasClass(element, 'dshgg-splitter')).length, 1)
  assert.equal(pane(mounted, 'dshgg-paneTop').props['data-view-hidden'], undefined)
  assert.equal(pane(mounted, 'dshgg-paneBottom').props['data-view-hidden'], undefined)

  await toggleToolbarView(mounted, 'sections.workspace')
  assert.equal(pane(mounted, 'dshgg-paneTop').props['data-view-hidden'], 'true')
  assert.equal(pane(mounted, 'dshgg-paneBottom').props['data-view-hidden'], undefined)
  assert.equal(pane(mounted, 'dshgg-paneBottom').props.style?.flex, '1 1 0px')
  assert.equal(
    mounted.harness.findAll((element) => hasClass(element, 'dshgg-splitter')).length,
    0,
    'the hidden Workspace partition leaves no divider',
  )

  await toggleToolbarView(mounted, 'sections.workspace')
  assert.equal(pane(mounted, 'dshgg-paneTop').props['data-view-hidden'], undefined)
  await toggleToolbarView(mounted, 'sections.graph')
  assert.equal(pane(mounted, 'dshgg-paneBottom').props['data-view-hidden'], 'true')
  assert.equal(pane(mounted, 'dshgg-paneTop').props['data-view-hidden'], undefined)
  assert.equal(pane(mounted, 'dshgg-paneTop').props.style?.flex, '1 1 0px')
  assert.equal(mounted.harness.findAll((element) => hasClass(element, 'dshgg-splitter')).length, 0)
  await toggleToolbarView(mounted, 'sections.workspace')
  assert.equal(
    mounted.harness.findAll((element) => element.type === 'textarea').length,
    0,
    'hiding Workspace also hides the commit box',
  )
  assert.ok(
    toolbarButton(mounted, 'menu.more'),
    'the toolbar stays available with everything hidden',
  )
  await mounted.harness.dispose()
})

test('commit details and output cards overlay the Repositories partition', async () => {
  const form = viewForm({ repositories: true, workspace: true, graph: true })
  const mounted = await mountGit({ preferenceForm: form })
  const content = (): TestElement => {
    const [element] = mounted.harness.findAll((candidate) => hasClass(candidate, 'dshgg-content'))
    assert.ok(element, 'no panel content rendered')
    return element
  }
  const sectionInsideContent = (): number =>
    collectElements(content(), (element) => element === repositorySection(mounted)).length
  const coveredWithContent = (): void => {
    assert.equal(
      sectionInsideContent(),
      1,
      'the Repositories partition stays in the underlay the card covers',
    )
    assert.equal(content().props.inert, true, 'the covered Repositories partition takes no input')
    assert.equal(content().props['aria-hidden'], 'true')
  }

  assert.equal(
    sectionInsideContent(),
    1,
    'the Repositories partition shares the panel content stage with the other sections',
  )
  assert.equal(content().props.inert, undefined)

  await openCommitDetails(mounted)
  coveredWithContent()
  assert.match(elementText(commitCard(mounted.harness)), /commitDetails\.files/)
  mounted.harness.click(buttonByLabel(mounted.harness, 'commitDetails.back'))
  await finishMotion(mounted.harness)

  await openOutput(mounted)
  coveredWithContent()
  assert.match(elementText(outputCard(mounted.harness)), /output\.title/)
  await mounted.harness.dispose()
})

test('collapsing and hiding are independent and hidden partitions keep collapsed state', async () => {
  const mounted = await mountGit()
  const workspaceToggle = (): TestElement => {
    const [toggle] = collectElements(
      workspaceSection(mounted),
      (element) => element.type === 'button' && hasClass(element, 'dshgg-sectionToggle'),
    )
    assert.ok(toggle)
    return toggle
  }
  assert.equal(workspaceToggle().props['aria-expanded'], true)
  mounted.harness.click(workspaceToggle())
  await mounted.harness.flush()
  assert.equal(workspaceToggle().props['aria-expanded'], false)

  await toggleToolbarView(mounted, 'sections.workspace')
  await toggleToolbarView(mounted, 'sections.workspace')
  assert.equal(
    workspaceToggle().props['aria-expanded'],
    false,
    'the collapse state survives hiding',
  )
  assert.ok(workspaceSection(mounted), 'the hidden Workspace section keeps its DOM')
  await mounted.harness.dispose()
})

test('view choices persist in the profile and hot updates reach the mounted panel', async () => {
  const form = createConfigForm()
  const first = await mountGit({ preferenceForm: form })
  await toggleToolbarView(first, 'sections.repositories')
  const lastWrite = form.writes.at(-1)
  assert.ok(lastWrite, 'toggling a view writes the profile')
  assert.deepEqual(lastWrite.ops, [{ op: 'set', path: ['views', 'repositories'], value: true }])
  await first.harness.dispose()

  const second = await mountGit({ preferenceForm: form })
  await openToolbarMenu(second)
  assert.equal(toolbarItem(second, 'sections.repositories').props['aria-checked'], true)
  const snapshot = form.form.getSnapshot()
  form.publish({
    ...snapshot,
    value: {
      ...(snapshot.value as Record<string, unknown>),
      views: { repositories: true, workspace: false, graph: true },
    },
    revision: (snapshot.revision ?? 0) + 1,
  })
  await second.harness.flush()
  assert.equal(toolbarItem(second, 'sections.workspace').props['aria-checked'], false)
  assert.equal(pane(second, 'dshgg-paneTop').props['data-view-hidden'], 'true')
  await second.harness.dispose()
})

test('a refused view write keeps the local choice and reports a notice; no settings domain still toggles', async () => {
  const form = createConfigForm()
  form.accept = false
  const refused = await mountGit({ preferenceForm: form })
  await toggleToolbarView(refused, 'sections.repositories')
  assert.equal(toolbarItem(refused, 'sections.repositories').props['aria-checked'], true)
  assert.equal(
    refused.harness.findAll((element) => hasClass(element, 'dshgg-repositoriesView')).length,
    1,
  )
  assert.deepEqual(refused.components.notifications.at(-1), {
    text: 'views.notSaved',
    success: false,
  })
  await refused.harness.dispose()

  const noDomainForm = createConfigForm()
  const noDomain = await mountGit({ preferenceForm: noDomainForm, configForms: false })
  await toggleToolbarView(noDomain, 'sections.repositories')
  assert.equal(toolbarItem(noDomain, 'sections.repositories').props['aria-checked'], true)
  assert.equal(
    noDomain.harness.findAll((element) => hasClass(element, 'dshgg-repositoriesView')).length,
    1,
  )
  assert.equal(noDomain.components.notifications.length, 0)
  assert.deepEqual(noDomainForm.writes, [])
  await noDomain.harness.dispose()
})

test('descendant discovery shows the count hint, sorts entries and selects the first default', async () => {
  const form = viewForm({ repositories: true, workspace: true, graph: true })
  const mounted = await mountGit({
    preferenceForm: form,
    repositories: {
      sessionDirectory: '/tmp/plain',
      repositories: [
        {
          repoId: 'repo-z',
          name: 'zeta',
          root: '/tmp/plain/zeta',
          relativePath: 'zeta',
          containsSession: false,
          kind: 'repository',
        },
        {
          repoId: 'repo-a',
          name: 'alpha',
          root: '/tmp/plain/alpha',
          relativePath: 'alpha',
          containsSession: false,
          kind: 'repository',
        },
      ],
      truncated: true,
    },
    status: statusFor('alpha-branch', []),
  })
  const section = repositorySection(mounted)
  assert.match(elementText(section), /repositories\.discovered:.*2|discovered/)
  const [count] = collectElements(section, (element) => hasClass(element, 'dshgg-sectionCount'))
  assert.equal(elementText(count), '2')
  assert.match(elementText(section), /repositories\.truncated/)
  const rows = repositoryRows(mounted)
  assert.deepEqual(
    rows.map((row) => {
      const [name] = collectElements(row, (element) => hasClass(element, 'dshgg-fileName'))
      assert.ok(name)
      return elementText(name)
    }),
    ['alpha', 'zeta'],
  )
  assert.equal(rows[0]?.props['aria-selected'], true)
  assert.equal(rows[1]?.props['aria-selected'], false)
  for (const row of rows) {
    assert.equal(row.type, 'div', 'repository rows keep the shared row element')
    assert.equal(row.props.role, 'option')
    assert.equal(row.props.tabIndex, 0, 'repository rows stay keyboard-focusable')
    assert.notEqual(row.props['aria-disabled'], 'true')
    assert.ok(hasClass(row, 'dshgg-row'), 'repository rows keep the shared compact row')
    assert.equal(
      row.props.style?.paddingLeft,
      '6px',
      'top-level repository rows keep only the shared row padding',
    )
    for (const shared of ['dshgg-rowIcon', 'dshgg-fileName']) {
      assert.equal(
        collectElements(row, (element) => hasClass(element, shared)).length,
        1,
        `repository row reuses the shared ${shared.replace('dshgg-', '')} slot`,
      )
    }
    assert.equal(
      collectElements(row, (element) => hasClass(element, 'dshgg-fileDir')).length,
      0,
      'repository rows no longer display a path',
    )
    assert.doesNotMatch(elementText(row), /alpha\/|zeta\//)
  }
  const [repoBody] = collectElements(section, (element) => hasClass(element, 'dshgg-repoBody'))
  assert.ok(repoBody, 'repository notes and rows share one inset body')
  assert.ok(
    collectElements(repoBody, (element) => hasClass(element, 'dshgg-note')).length > 0,
    'repository notes render inside the shared-inset body',
  )
  assert.ok(mounted.harness.findAll((element) => hasClass(element, 'dshgg-split')).length)
  assert.equal(mounted.harness.text().includes('noRepo.title'), false)
  const status = lastCall(mounted, 'status')
  assert.equal(status?.repoId, 'repo-a')
  await mounted.harness.dispose()
})

test('descendant discovery selects and displays the first repository while Repositories is hidden', async () => {
  const mounted = await mountGit({
    repositories: {
      sessionDirectory: '/tmp/plain',
      repositories: [
        {
          repoId: 'repo-z',
          name: 'zeta',
          root: '/tmp/plain/zeta',
          relativePath: 'zeta',
          containsSession: false,
          kind: 'repository',
        },
        {
          repoId: 'repo-a',
          name: 'alpha',
          root: '/tmp/plain/alpha',
          relativePath: 'alpha',
          containsSession: false,
          kind: 'repository',
        },
      ],
      truncated: false,
    },
    status: statusFor('alpha-branch', [], '/tmp/plain/alpha'),
    history: historyFor('Alpha commit'),
  })
  assert.equal(opCount(mounted, 'repositories'), 1)
  assert.equal(
    mounted.calls.find((call) => call.op === 'repositories')?.scope,
    undefined,
    'discovery does not vary with the Repositories partition',
  )
  assert.equal(lastCall(mounted, 'status')?.repoId, 'repo-a')
  assert.equal(lastCall(mounted, 'history')?.repoId, 'repo-a')
  assert.equal(mounted.harness.text().includes('noRepo.title'), false)
  assert.equal(mounted.harness.text().includes('scm.init'), false)
  assert.match(mounted.harness.text(), /alpha-branch/)
  assert.match(mounted.harness.text(), /Alpha commit/)

  await toggleToolbarView(mounted, 'sections.repositories')
  assert.equal(
    opCount(mounted, 'repositories'),
    1,
    'showing the Repositories partition does not rediscover',
  )
  assert.equal(lastCall(mounted, 'status')?.repoId, 'repo-a')
  assert.equal(repoRow(mounted, 'repo-a').props['aria-selected'], true)
  assert.match(elementText(repositorySection(mounted)), /repositories\.discovered:.*2|discovered/)
  await mounted.harness.dispose()
})

test('nested repositories render as an indented tree with Code OSS repository icons', async () => {
  const form = viewForm({ repositories: true, workspace: true, graph: true })
  const deep: RepositoryEntry = {
    repoId: 'repo-deep',
    name: 'deep',
    root: '/repo/sub/deep',
    relativePath: 'sub/deep',
    containsSession: false,
    kind: 'repository',
  }
  const mounted = await mountGit({
    preferenceForm: form,
    repositories: {
      sessionDirectory: '/repo',
      repositories: [REPO_A, REPO_B, deep],
      truncated: false,
    },
    status: STATUS_A,
  })
  const rows = repositoryRows(mounted)
  const names = rows.map((row) => {
    const [name] = collectElements(row, (element) => hasClass(element, 'dshgg-fileName'))
    assert.ok(name, 'every repository row keeps its shared name slot')
    return elementText(name)
  })
  assert.deepEqual(names, ['alpha', 'beta', 'deep'])
  assert.deepEqual(
    rows.map((row) => row.props['data-depth']),
    ['0', '1', '2'],
  )
  assert.deepEqual(
    rows.map((row) => row.props.style?.paddingLeft),
    ['28px', '42px', '56px'],
    'nested lists reserve the disclosure column and each level adds the shared nesting step',
  )
  assert.deepEqual(
    rows.map((row) => collectElements(row, (element) => hasClass(element, 'dshgg-guides')).length),
    [0, 0, 0],
    'repository rows draw no indent-guide layer',
  )
  assert.deepEqual(
    rows.map(
      (row) =>
        collectElements(row, (element) => hasClass(element, 'dshgg-repoSelectedIcon')).length,
    ),
    [1, 0, 0],
    'only the selected row takes the primary repository-icon tone',
  )
  const disclosures = rows.map((row) =>
    collectElements(
      row,
      (element) => element.type === 'button' && hasClass(element, 'dshgg-disclosure'),
    ),
  )
  assert.deepEqual(
    disclosures.map((buttons) => buttons.length),
    [1, 1, 0],
    'only repositories with descendants offer an expand or collapse control',
  )
  assert.deepEqual(
    disclosures.slice(0, 2).map((buttons) => buttons[0]?.props.style?.left),
    ['4px', '18px'],
    'parent disclosures sit in the reserved column left of their rows',
  )
  for (const buttons of disclosures) {
    const button = buttons[0]
    if (button === undefined) continue
    assert.equal(button.props['aria-expanded'], true)
    assert.equal(button.props['aria-label'], 'repositories.collapse')
    assert.notEqual(button.props.disabled, true)
  }
  const icons = rows.map(repoIconParts)
  const paths = icons.map(({ path }) => String(path.props.d))
  assert.match(paths[0] ?? '', /^M12\.5 12C/, 'repository rows use the Code OSS repo glyph')
  assert.notEqual(paths[0], paths[1], 'the selected row uses the selected repository glyph')
  assert.equal(paths[1], paths[2], 'unselected rows share the unselected repository glyph')
  assert.match(paths[0] ?? '', /5\.646 5\.646/, 'the selected glyph carries Code OSS check')
  for (const { svg } of icons) {
    assert.equal(svg.props.fill, 'currentColor')
    assert.equal(svg.props.stroke, 'none')
  }
  await mounted.harness.dispose()
})

test('submodule and worktree repositories use their Code OSS glyphs while selection tints them', async () => {
  const form = viewForm({ repositories: true, workspace: true, graph: true })
  const submodule: RepositoryEntry = {
    repoId: 'repo-sub',
    name: 'sub',
    root: '/repo/libs/core',
    relativePath: 'libs/core',
    containsSession: false,
    kind: 'submodule',
  }
  const worktree: RepositoryEntry = {
    repoId: 'repo-worktree',
    name: 'linked',
    root: '/repo/linked',
    relativePath: 'linked',
    containsSession: false,
    kind: 'worktree',
  }
  const mounted = await mountGit({
    preferenceForm: form,
    repositories: {
      sessionDirectory: '/repo',
      repositories: [REPO_A, submodule, worktree],
      truncated: false,
    },
    statusPages: [STATUS_A, statusFor('sub-branch', [], '/repo/libs/core')],
    historyPages: [HISTORY_A, historyFor('Sub commit')],
  })
  const rowByText = (text: string): TestElement => {
    const row = repositoryRows(mounted).find((candidate) => elementText(candidate).includes(text))
    assert.ok(row, `no repository row containing ${text}`)
    return row
  }
  const pathOf = (row: TestElement): string => String(repoIconParts(row).path.props.d)

  assert.match(pathOf(rowByText('alpha')), /^M12\.5 12C/)
  assert.match(
    pathOf(rowByText('alpha')),
    /5\.646 5\.646/,
    'the selected repo uses its checked glyph',
  )
  assert.match(pathOf(rowByText('sub')), /^M6\.5 8C/, 'a submodule uses the archive glyph')
  assert.match(pathOf(rowByText('linked')), /^M12\.854 14\.8542/, 'a worktree uses its glyph')
  assert.deepEqual(
    repositoryRows(mounted).map(
      (row) =>
        collectElements(row, (element) => hasClass(element, 'dshgg-repoSelectedIcon')).length,
    ),
    [1, 0, 0],
  )

  mounted.harness.click(rowByText('sub'))
  await mounted.harness.flush()
  const selected = rowByText('sub')
  assert.equal(selected.props['aria-selected'], true)
  assert.equal(
    collectElements(selected, (element) => hasClass(element, 'dshgg-repoSelectedIcon')).length,
    1,
    'a selected submodule keeps its archive glyph and takes the selected tone',
  )
  assert.match(pathOf(selected), /^M6\.5 8C/)
  assert.doesNotMatch(
    pathOf(rowByText('alpha')),
    /5\.646 5\.646/,
    'the previous selection returns to the unselected repository glyph',
  )
  await mounted.harness.dispose()
})

test('repository tree disclosure controls collapse and expand subtrees without changing selection or running Git', async () => {
  const form = viewForm({ repositories: true, workspace: true, graph: true })
  const deep: RepositoryEntry = {
    repoId: 'repo-deep',
    name: 'deep',
    root: '/repo/sub/deep',
    relativePath: 'sub/deep',
    containsSession: false,
    kind: 'repository',
  }
  const mounted = await mountGit({
    preferenceForm: form,
    repositories: {
      sessionDirectory: '/repo',
      repositories: [REPO_A, REPO_B, deep],
      truncated: false,
    },
    statusPages: [STATUS_A, STATUS_B],
    historyPages: [HISTORY_A, HISTORY_B],
  })
  const rowNames = (): string[] =>
    repositoryRows(mounted).map((row) => {
      const [name] = collectElements(row, (element) => hasClass(element, 'dshgg-fileName'))
      assert.ok(name, 'every repository row keeps its shared name slot')
      return elementText(name)
    })

  assert.deepEqual(rowNames(), ['alpha', 'beta', 'deep'])
  assert.equal(repoDisclosure(mounted, 'repo-a').props['aria-expanded'], true)
  assert.equal(repoDisclosure(mounted, 'repo-b').props['aria-expanded'], true)

  const initialStatus = opCount(mounted, 'status')
  mounted.harness.click(repoDisclosure(mounted, 'repo-b'))
  await mounted.harness.flush()
  assert.deepEqual(rowNames(), ['alpha', 'beta'])
  assert.equal(repoDisclosure(mounted, 'repo-b').props['aria-expanded'], false)
  assert.equal(repoDisclosure(mounted, 'repo-b').props['aria-label'], 'repositories.expand')
  assert.equal(repoRow(mounted, 'repo-a').props['aria-selected'], true)
  assert.equal(opCount(mounted, 'status'), initialStatus, 'collapsing does not reload a repository')

  mounted.harness.click(toolbarButton(mounted, 'refresh'))
  await mounted.harness.flush()
  await mounted.harness.flush()
  assert.deepEqual(rowNames(), ['alpha', 'beta'], 'a refresh keeps the collapse state')
  assert.equal(repoDisclosure(mounted, 'repo-b').props['aria-expanded'], false)

  mounted.harness.click(repoRow(mounted, 'repo-b'))
  await mounted.harness.flush()
  assert.equal(repoRow(mounted, 'repo-b').props['aria-selected'], true)
  const before = opCount(mounted, 'status')
  mounted.harness.click(repoDisclosure(mounted, 'repo-b'))
  await mounted.harness.flush()
  assert.deepEqual(rowNames(), ['alpha', 'beta', 'deep'])
  assert.equal(repoDisclosure(mounted, 'repo-b').props['aria-expanded'], true)
  assert.equal(repoRow(mounted, 'repo-b').props['aria-selected'], true)
  assert.equal(opCount(mounted, 'status'), before)

  mounted.harness.click(repoDisclosure(mounted, 'repo-b'))
  await mounted.harness.flush()
  assert.deepEqual(rowNames(), ['alpha', 'beta'])
  assert.equal(repoDisclosure(mounted, 'repo-b').props['aria-expanded'], false)
  assert.equal(repoRow(mounted, 'repo-b').props['aria-selected'], true)

  mounted.harness.click(repoDisclosure(mounted, 'repo-a'))
  await mounted.harness.flush()
  assert.deepEqual(rowNames(), ['alpha'], 'a collapsed ancestor hides its whole subtree')
  assert.equal(repoDisclosure(mounted, 'repo-a').props['aria-expanded'], false)

  mounted.harness.click(repoDisclosure(mounted, 'repo-a'))
  await mounted.harness.flush()
  assert.deepEqual(
    rowNames(),
    ['alpha', 'beta'],
    'expanding an ancestor preserves the collapse state of its descendants',
  )
  assert.equal(repoDisclosure(mounted, 'repo-b').props['aria-expanded'], false)
  assert.equal(repoRow(mounted, 'repo-b').props['aria-selected'], true)

  mounted.harness.click(repoDisclosure(mounted, 'repo-b'))
  await mounted.harness.flush()
  assert.deepEqual(rowNames(), ['alpha', 'beta', 'deep'])
  assert.equal(repoDisclosure(mounted, 'repo-b').props['aria-expanded'], true)
  assert.equal(repoRow(mounted, 'repo-b').props['aria-selected'], true)
  assert.equal(opCount(mounted, 'status'), before)
  await mounted.harness.dispose()
})

test('a repository row menu offers the Source Control actions without Workspace-only view choices', async () => {
  const form = viewForm({ repositories: true, workspace: true, graph: true })
  const mounted = await mountGit({
    preferenceForm: form,
    repositories: {
      sessionDirectory: '/repo',
      repositories: [REPO_A, REPO_B],
      truncated: false,
    },
    status: STATUS_A,
  })
  const trigger = repoMenuButton(mounted, 'repo-a')
  assert.equal(trigger.props['aria-expanded'], false)
  mounted.harness.click(trigger)
  await mounted.harness.flush()
  assert.equal(repoMenuButton(mounted, 'repo-a').props['aria-expanded'], true)
  assert.equal(repoMenuButton(mounted, 'repo-b').props['aria-expanded'], false)
  const section = repositorySection(mounted)
  const items = collectElements(
    section,
    (element) => element.type === 'button' && hasClass(element, 'dshgg-menuItem'),
  )
  const labels = items.map((item) => elementText(item))
  assert.ok(labels.includes('scm.fetch'), 'repository actions are available from the row')
  assert.ok(labels.includes('scm.commit'))
  assert.equal(labels.includes('menu.showOutput'), false, 'Show Output stays in the toolbar menu')
  assert.equal(labels.includes('scm.viewSort'), false, 'Workspace view choices stay out')

  const fetch = items.find((item) => elementText(item) === 'scm.fetch')
  assert.ok(fetch)
  mounted.harness.click(fetch)
  await mounted.harness.flush()
  assert.equal(lastCall(mounted, 'fetch')?.repoId, 'repo-a')
  assert.equal(repoMenuButton(mounted, 'repo-a').props['aria-expanded'], false)
  await mounted.harness.dispose()
})

test('opening a non-selected repository row menu switches to it and addresses its commands by identity', async () => {
  const form = viewForm({ repositories: true, workspace: true, graph: true })
  const mounted = await mountGit({
    preferenceForm: form,
    repositories: {
      sessionDirectory: '/repo',
      repositories: [REPO_A, REPO_B],
      truncated: false,
    },
    statusPages: [STATUS_A, STATUS_B],
    historyPages: [HISTORY_A, HISTORY_B],
  })
  mounted.harness.click(repoMenuButton(mounted, 'repo-b'))
  await mounted.harness.flush()
  await mounted.harness.flush()
  assert.equal(repoRow(mounted, 'repo-b').props['aria-selected'], true)
  assert.equal(lastCall(mounted, 'status')?.repoId, 'repo-b')
  assert.equal(repoMenuButton(mounted, 'repo-b').props['aria-expanded'], true)
  const [fetch] = collectElements(
    repositorySection(mounted),
    (element) =>
      element.type === 'button' &&
      hasClass(element, 'dshgg-menuItem') &&
      elementText(element) === 'scm.fetch',
  )
  assert.ok(fetch)
  mounted.harness.click(fetch)
  await mounted.harness.flush()
  assert.equal(lastCall(mounted, 'fetch')?.repoId, 'repo-b')
  assert.equal(repoMenuButton(mounted, 'repo-b').props['aria-expanded'], false)
  await mounted.harness.dispose()
})

test('repository rows omit paths and place an adaptive action left of the menu', async () => {
  const form = viewForm({ repositories: true, workspace: true, graph: true })
  const mounted = await mountGit({
    preferenceForm: form,
    repositories: {
      sessionDirectory: '/repo',
      repositories: [REPO_A, REPO_B],
      truncated: false,
    },
    status: STATUS_A,
    syncActions: { 'repo-a': 'sync', 'repo-b': 'publish' },
  })
  assert.equal(repoName(mounted, 'repo-a'), 'alpha')
  assert.equal(repoName(mounted, 'repo-b'), 'beta')
  for (const repoId of ['repo-a', 'repo-b']) {
    assert.equal(
      collectElements(repoRow(mounted, repoId), (element) => hasClass(element, 'dshgg-fileDir'))
        .length,
      0,
      'no repository row renders its path',
    )
  }
  const buttonsOf = (repoId: string): TestElement[] =>
    collectElements(
      repoRow(mounted, repoId),
      (element) => element.type === 'button' && hasClass(element, 'dshgg-iconBtn'),
    )
  const syncButtons = buttonsOf('repo-a')
  assert.deepEqual(
    syncButtons.map((button) => button.props['aria-label']),
    ['remote.sync', 'repositories.menu'],
    'the sync control sits immediately left of the row menu',
  )
  const publishButtons = buttonsOf('repo-b')
  assert.deepEqual(
    publishButtons.map((button) => button.props['aria-label']),
    ['remote.publishBranch', 'repositories.menu'],
    'a branch without an upstream offers Publish Branch in the same slot',
  )
  const syncGlyph = collectElements(
    syncButtons[0] as TestElement,
    (element) => element.type === 'path',
  )
  const publishGlyph = collectElements(
    publishButtons[0] as TestElement,
    (element) => element.type === 'path',
  )
  assert.match(String(syncGlyph[0]?.props.d), /^M14 3\.5V6\.5/)
  assert.match(String(publishGlyph[0]?.props.d), /^M4\.85 4\.85/)
  await mounted.harness.dispose()
})

test('repository row sync actions show divergence with arrows and counts', async () => {
  const form = viewForm({ repositories: true, workspace: true, graph: true })
  const mounted = await mountGit({
    preferenceForm: form,
    repositories: {
      sessionDirectory: '/repo',
      repositories: [REPO_A, REPO_B],
      truncated: false,
    },
    status: STATUS_A,
    syncActions: { 'repo-a': 'sync', 'repo-b': 'sync' },
    syncCounts: {
      'repo-a': { ahead: 9, behind: 8 },
      'repo-b': { ahead: 4, behind: 3 },
    },
  })
  const syncButton = (repoId: string): TestElement =>
    buttonInside(repoRow(mounted, repoId), 'remote.sync')
  assert.equal(
    elementText(syncButton('repo-a')),
    '2 1',
    'the selected row follows its live ahead and behind counts',
  )
  assert.equal(
    elementText(syncButton('repo-b')),
    '4 3',
    'a list-only row shows the counts the Host reported',
  )
  for (const button of [syncButton('repo-a'), syncButton('repo-b')]) {
    const paths = collectElements(button, (element) => element.type === 'path').map((path) =>
      String(path.props.d),
    )
    assert.ok(
      paths.some((d) => /^M14 3\.5V6\.5/.test(d)),
      'the sync action uses the Code OSS sync codicon',
    )
    assert.ok(
      paths.some((d) => /^M8 12\.8/.test(d)),
      'the up arrow pairs with the ahead count',
    )
    assert.ok(
      paths.some((d) => /^M8 3\.2/.test(d)),
      'the down arrow pairs with the behind count',
    )
  }
  await mounted.harness.dispose()
})

test('a repository without a remote hides its row sync action', async () => {
  const form = viewForm({ repositories: true, workspace: true, graph: true })
  const mounted = await mountGit({
    preferenceForm: form,
    repositories: {
      sessionDirectory: '/repo',
      repositories: [REPO_A],
      truncated: false,
    },
    status: createStatus({ repo: createRepo({ upstream: null }) }),
    syncActions: { 'repo-a': 'none' },
  })
  assert.equal(
    collectElements(
      repoRow(mounted, 'repo-a'),
      (element) =>
        element.type === 'button' &&
        (element.props['aria-label'] === 'remote.sync' ||
          element.props['aria-label'] === 'remote.publishBranch'),
    ).length,
    0,
  )
  assert.ok(repoMenuButton(mounted, 'repo-a'), 'the row menu stays available')
  await mounted.harness.dispose()
})

test('a row sync action selects that repository and runs Sync against its identity', async () => {
  const form = viewForm({ repositories: true, workspace: true, graph: true })
  const mounted = await mountGit({
    preferenceForm: form,
    repositories: {
      sessionDirectory: '/repo',
      repositories: [REPO_A, REPO_B],
      truncated: false,
    },
    statusPages: [STATUS_A, STATUS_B],
    historyPages: [HISTORY_A, HISTORY_B],
    syncActions: { 'repo-a': 'sync', 'repo-b': 'sync' },
  })
  mounted.harness.click(buttonInside(repoRow(mounted, 'repo-b'), 'remote.sync'))
  await mounted.harness.flush()
  await mounted.harness.flush()
  assert.equal(repoRow(mounted, 'repo-b').props['aria-selected'], true)
  assert.equal(lastCall(mounted, 'sync')?.repoId, 'repo-b')
  assert.ok(
    mounted.components.notifications.some(
      (notification) => notification.success && notification.text === 'remote.syncDone',
    ),
  )
  await mounted.harness.dispose()
})

test('a row sync action closes the open actions menu before it runs', async () => {
  const form = viewForm({ repositories: true, workspace: true, graph: true })
  const mounted = await mountGit({
    preferenceForm: form,
    repositories: {
      sessionDirectory: '/repo',
      repositories: [REPO_A],
      truncated: false,
    },
    status: STATUS_A,
    syncActions: { 'repo-a': 'sync' },
  })
  mounted.harness.click(repoMenuButton(mounted, 'repo-a'))
  await mounted.harness.flush()
  assert.equal(repoMenuButton(mounted, 'repo-a').props['aria-expanded'], true)
  mounted.harness.click(buttonInside(repoRow(mounted, 'repo-a'), 'remote.sync'))
  await mounted.harness.flush()
  await mounted.harness.flush()
  assert.equal(lastCall(mounted, 'sync')?.repoId, 'repo-a')
  assert.equal(
    repoMenuButton(mounted, 'repo-a').props['aria-expanded'],
    false,
    'the row menu retires when its sync action starts',
  )
  await mounted.harness.dispose()
})

test('a row publish action selects that repository, publishes it and flips the row to Sync', async () => {
  const form = viewForm({ repositories: true, workspace: true, graph: true })
  const unpublished = createStatus({
    repo: createRepo({ root: '/repo/sub', cwd: '/repo/sub', branch: 'feature-b', upstream: null }),
  })
  const published = createStatus({
    repo: createRepo({
      root: '/repo/sub',
      cwd: '/repo/sub',
      branch: 'feature-b',
      upstream: 'origin/feature-b',
    }),
  })
  const mounted = await mountGit({
    preferenceForm: form,
    repositories: {
      sessionDirectory: '/repo',
      repositories: [REPO_A, REPO_B],
      truncated: false,
    },
    statusPages: [STATUS_A, unpublished, published],
    historyPages: [HISTORY_A, HISTORY_B, HISTORY_B],
    syncActions: { 'repo-a': 'sync', 'repo-b': 'publish' },
  })
  assert.ok(buttonInside(repoRow(mounted, 'repo-b'), 'remote.publishBranch'))
  mounted.harness.click(buttonInside(repoRow(mounted, 'repo-b'), 'remote.publishBranch'))
  await mounted.harness.flush()
  await mounted.harness.flush()
  await mounted.harness.flush()
  assert.equal(repoRow(mounted, 'repo-b').props['aria-selected'], true)
  const publishedCall = lastCall(mounted, 'publish')
  assert.equal(publishedCall?.repoId, 'repo-b')
  assert.equal(publishedCall?.remote, 'origin')
  assert.ok(
    mounted.components.notifications.some(
      (notification) => notification.success && notification.text === 'remote.publishDone',
    ),
  )
  assert.ok(
    buttonInside(repoRow(mounted, 'repo-b'), 'remote.sync'),
    'the selected row follows its live upstream and offers Sync after publishing',
  )
  assert.equal(
    collectElements(
      repoRow(mounted, 'repo-b'),
      (element) =>
        element.type === 'button' && element.props['aria-label'] === 'remote.publishBranch',
    ).length,
    0,
    'the publish action is replaced once the branch has an upstream',
  )
  await mounted.harness.dispose()
})

test('the context-menu gesture on a repository row opens the same actions menu', async () => {
  const form = viewForm({ repositories: true, workspace: true, graph: true })
  const mounted = await mountGit({
    preferenceForm: form,
    repositories: {
      sessionDirectory: '/repo',
      repositories: [REPO_A, REPO_B],
      truncated: false,
    },
    status: STATUS_A,
  })
  mounted.harness.contextmenu(repoRow(mounted, 'repo-a'))
  await mounted.harness.flush()
  assert.equal(repoMenuButton(mounted, 'repo-a').props['aria-expanded'], true)
  assert.ok(
    collectElements(
      repositorySection(mounted),
      (element) => hasClass(element, 'dshgg-menuItem') && elementText(element) === 'scm.fetch',
    ).length > 0,
    'the context gesture opens the row actions',
  )
  await mounted.harness.dispose()
})

test('repository rows switch repositories on Enter and Space', async () => {
  const form = viewForm({ repositories: true, workspace: true, graph: true })
  const mounted = await mountGit({
    preferenceForm: form,
    repositories: {
      sessionDirectory: '/repo',
      repositories: [REPO_A, REPO_B],
      truncated: false,
    },
    statusPages: [STATUS_A, STATUS_B, STATUS_A],
    historyPages: [HISTORY_A, HISTORY_B, HISTORY_A],
  })
  mounted.harness.keydown(repoRow(mounted, 'repo-b'), { key: 'Enter' })
  await mounted.harness.flush()
  assert.equal(repoRow(mounted, 'repo-b').props['aria-selected'], true)
  mounted.harness.keydown(repoRow(mounted, 'repo-a'), { key: ' ' })
  await mounted.harness.flush()
  assert.equal(repoRow(mounted, 'repo-a').props['aria-selected'], true)
  await mounted.harness.dispose()
})

test('manual refresh reloads repositories and falls back once when the selection disappears', async () => {
  const form = viewForm({ repositories: true, workspace: true, graph: true })
  const mounted = await mountGit({
    preferenceForm: form,
    repositoryPages: pages([REPO_A, REPO_B], [REPO_A]),
  })
  assert.equal(repositoryRows(mounted).length, 2)
  mounted.harness.click(repoRow(mounted, 'repo-b'))
  await mounted.harness.flush()
  assert.equal(repoRow(mounted, 'repo-b').props['aria-selected'], true)
  assert.equal(lastCall(mounted, 'status')?.repoId, 'repo-b')

  mounted.harness.click(toolbarButton(mounted, 'refresh'))
  await mounted.harness.flush()
  await mounted.harness.flush()
  assert.equal(repositoryRows(mounted).length, 1)
  assert.equal(repoRow(mounted, 'repo-a').props['aria-selected'], true)
  assert.equal(
    mounted.components.notifications.filter(
      (notification) => notification.text === 'repositories.missing',
    ).length,
    1,
  )
  assert.equal(lastCall(mounted, 'status')?.repoId, 'repo-a')
  await mounted.harness.dispose()
})

test('switching repositories reloads data, resets transient surfaces and restores per-repository drafts', async () => {
  const form = viewForm({ repositories: true, workspace: true, graph: true })
  const mounted = await mountGit({
    preferenceForm: form,
    repositories: {
      sessionDirectory: '/repo',
      repositories: [REPO_A, REPO_B],
      truncated: false,
    },
    statusPages: [STATUS_A, STATUS_B],
    historyPages: [HISTORY_A, HISTORY_B],
    commitDetails: COMMIT_DETAILS,
  })
  assert.match(mounted.harness.text(), /feature-a/)
  assert.match(mounted.harness.text(), /Alpha commit/)
  mounted.harness.change(commitBox(mounted.harness), 'Draft A')
  await mounted.harness.flush()
  assert.equal(commitBox(mounted.harness)?.props.value, 'Draft A')

  const firstRow = graphRows(mounted.harness)[0]
  assert.ok(firstRow)
  mounted.harness.click(firstRow)
  await mounted.harness.flush()
  assert.equal(
    mounted.harness.findAll((element) => hasClass(element, 'dshgg-graphChange')).length > 0,
    true,
    'the commit expansion is open before the switch',
  )
  await openToolbarMenu(mounted)
  assert.equal(toolbarButton(mounted, 'menu.more').props['aria-expanded'], true)

  mounted.harness.click(repoRow(mounted, 'repo-b'))
  await mounted.harness.flush()
  assert.equal(repoRow(mounted, 'repo-b').props['aria-selected'], true)
  assert.equal(repoRow(mounted, 'repo-a').props['aria-selected'], false)
  assert.equal(toolbarButton(mounted, 'menu.more').props['aria-expanded'], false)
  assert.match(mounted.harness.text(), /feature-b/)
  assert.match(mounted.harness.text(), /Beta commit/)
  assert.equal(commitBox(mounted.harness)?.props.value, '')
  assert.equal(
    mounted.harness.findAll((element) => hasClass(element, 'dshgg-graphChange')).length,
    0,
    'expanded commits reset on a repository switch',
  )
  assert.equal(lastCall(mounted, 'status')?.repoId, 'repo-b')
  const historyCall = lastCall(mounted, 'history')
  assert.equal(historyCall?.repoId, 'repo-b')

  const rowB = mounted.harness
    .findAll(
      (element) => hasClass(element, 'dshgg-fileRow') && element.props.title === 'only-b.txt',
    )
    .at(-1)
  assert.ok(rowB)
  mounted.harness.click(buttonInside(rowB, 'actions.stage'))
  await mounted.harness.flush()
  const stage = lastCall(mounted, 'stage')
  assert.equal(stage?.repoId, 'repo-b')
  assert.deepEqual(stage?.paths, ['only-b.txt'])

  mounted.harness.change(commitBox(mounted.harness), 'Draft B')
  await mounted.harness.flush()
  mounted.harness.click(repoRow(mounted, 'repo-a'))
  await mounted.harness.flush()
  assert.equal(commitBox(mounted.harness)?.props.value, 'Draft A')
  await mounted.harness.dispose()
})

test('a running write disables switching and hiding Repositories does not rediscover', async () => {
  const gate = deferred()
  const form = viewForm({ repositories: true, workspace: true, graph: true })
  const mounted = await mountGit({
    preferenceForm: form,
    repositories: {
      sessionDirectory: '/repo',
      repositories: [REPO_A, REPO_B],
      truncated: false,
    },
    syncActions: { 'repo-a': 'sync', 'repo-b': 'sync' },
    pending: { op: 'stage', until: gate.promise },
  })
  const row = mounted.harness
    .findAll(
      (element) => hasClass(element, 'dshgg-fileRow') && element.props.title === 'src/app.js',
    )
    .at(-1)
  assert.ok(row)
  mounted.harness.click(buttonInside(row, 'actions.stage'))
  await mounted.harness.flush()
  assert.equal(repoRow(mounted, 'repo-b').props['aria-disabled'], 'true')
  assert.equal(repoRow(mounted, 'repo-b').props.tabIndex, -1)
  assert.equal(repoMenuButton(mounted, 'repo-b').props.disabled, true)
  assert.equal(
    buttonInside(repoRow(mounted, 'repo-b'), 'remote.sync').props.disabled,
    true,
    'a running write also disables the row sync action',
  )
  assert.equal(repoDisclosure(mounted, 'repo-a').props.disabled, true)
  mounted.harness.click(repoRow(mounted, 'repo-b'))
  await mounted.harness.flush()
  assert.equal(repoRow(mounted, 'repo-a').props['aria-selected'], true)

  await toggleToolbarView(mounted, 'sections.repositories')
  assert.equal(opCount(mounted, 'repositories'), 1, 'hiding the partition does not rediscover')
  assert.equal(
    mounted.harness.findAll((element) => hasClass(element, 'dshgg-repositoriesHidden')).length,
    1,
    'the hidden wrapper appears immediately',
  )

  gate.release()
  await mounted.harness.flush()
  await mounted.harness.flush()
  assert.equal(opCount(mounted, 'repositories'), 1, 'finishing the write does not rediscover')
  assert.equal(repoRow(mounted, 'repo-a').props['aria-selected'], true)
  assert.equal(lastCall(mounted, 'status')?.repoId, 'repo-a')
  await mounted.harness.dispose()
})

test('late status and history answers from a previous repository are dropped', async () => {
  const statusGate = deferred()
  const historyGate = deferred()
  const form = viewForm({ repositories: true, workspace: true, graph: true })
  const mounted = await mountGit({
    preferenceForm: form,
    repositories: {
      sessionDirectory: '/repo',
      repositories: [REPO_A, REPO_B],
      truncated: false,
    },
    statusPages: [STATUS_A, STATUS_B],
    historyPages: [HISTORY_A, HISTORY_B],
    statusGates: [statusGate.promise, undefined],
    historyGates: [historyGate.promise, undefined],
  })
  assert.equal(mounted.calls.find((call) => call.op === 'status')?.repoId, 'repo-a')
  assert.equal(mounted.calls.find((call) => call.op === 'history')?.repoId, 'repo-a')
  mounted.harness.click(repoRow(mounted, 'repo-b'))
  await mounted.harness.flush()
  assert.match(mounted.harness.text(), /feature-b/)
  assert.match(mounted.harness.text(), /Beta commit/)
  statusGate.release()
  historyGate.release()
  await mounted.harness.flush()
  assert.match(mounted.harness.text(), /feature-b/)
  assert.doesNotMatch(mounted.harness.text(), /feature-a/)
  assert.match(mounted.harness.text(), /Beta commit/)
  assert.doesNotMatch(mounted.harness.text(), /Alpha commit/)
  await mounted.harness.dispose()
})

test('a generation that answers after switching repositories does not fill the new draft', async () => {
  const gate = deferred()
  const form = viewForm({ repositories: true, workspace: true, graph: true })
  const mounted = await mountGit({
    preferenceForm: form,
    repositories: {
      sessionDirectory: '/repo',
      repositories: [REPO_A, REPO_B],
      truncated: false,
    },
    statusPages: [STATUS_A, STATUS_B],
    historyPages: [HISTORY_A, HISTORY_B],
    pending: { op: 'generate-commit-message', until: gate.promise },
    commitMessage: 'Late AI draft',
  })
  mounted.harness.click(buttonByLabel(mounted.harness, 'commit.suggest'))
  await mounted.harness.flush()
  mounted.harness.click(repoRow(mounted, 'repo-b'))
  await mounted.harness.flush()
  assert.equal(commitBox(mounted.harness)?.props.value, '')
  gate.release()
  await mounted.harness.flush()
  assert.equal(commitBox(mounted.harness)?.props.value, '')
  assert.equal(
    mounted.components.notifications.some(
      (notification) => notification.text === 'commit.suggestDone',
    ),
    false,
  )
  await mounted.harness.dispose()
})

test('diff tabs keep their opening repository across a switch', async () => {
  const form = viewForm({ repositories: true, workspace: true, graph: true })
  const mounted = await mountGit({
    preferenceForm: form,
    repositories: {
      sessionDirectory: '/repo',
      repositories: [REPO_A, REPO_B],
      truncated: false,
    },
    statusPages: [STATUS_A, STATUS_B],
  })
  const openFile = async (path: string): Promise<void> => {
    const row = mounted.harness
      .findAll((element) => hasClass(element, 'dshgg-fileRow') && element.props.title === path)
      .at(-1)
    assert.ok(row, `no file row for ${path}`)
    mounted.harness.click(row)
    await mounted.harness.flush()
  }
  await openFile('src/app.js')
  assert.equal(mounted.openedTabs.at(-1)?.options.params.repoId, 'repo-a')
  mounted.harness.click(repoRow(mounted, 'repo-b'))
  await mounted.harness.flush()
  assert.equal(mounted.openedTabs.at(-1)?.options.params.repoId, 'repo-a')
  await openFile('only-b.txt')
  assert.equal(mounted.openedTabs.at(-1)?.options.params.repoId, 'repo-b')
  await mounted.harness.dispose()
})

test('a diff tab whose repository is unavailable shows a failure with retry and addresses the Host by repoId', async () => {
  const diffPayload = {
    path: 'src/app.js',
    staged: false,
    untracked: false,
    binary: false,
    truncated: false,
    additions: 1,
    deletions: 0,
    hunks: [
      {
        header: '@@ -1,1 +1,2 @@',
        oldStart: 1,
        oldCount: 1,
        newStart: 1,
        newCount: 2,
        lines: [
          { t: ' ', text: 'one' },
          { t: '+', text: 'TWO' },
        ],
      },
    ],
  }
  let attempts = 0
  const requests: Array<Record<string, unknown>> = []
  const harness = createHarness({
    fetch: async (_url: string, init: { body: string }) => {
      const request = JSON.parse(init.body) as Record<string, unknown>
      requests.push(request)
      attempts += 1
      if (attempts === 1) {
        return {
          ok: false,
          status: 404,
          json: async () => ({
            ok: false,
            error: { code: 'repository-not-found', message: 'gone' },
          }),
        }
      }
      return { ok: true, status: 200, json: async () => ({ ok: true, value: diffPayload }) }
    },
    component: null,
    props: {},
  })
  const components = loadComponents(harness)
  const tab = {
    id: 'tab-gone',
    title: 'Diff',
    visible: true,
    signal: new AbortController().signal,
    actions: {
      openTab: () => {},
      openResource: () => {},
      close: () => {},
      bindCommands: () => () => {},
    },
    navigation: {
      params: { path: 'src/app.js', repoId: 'repo-gone', cwd: '/repo-other' },
      revision: 1,
    },
  }
  harness.setComponent(components.diff, {
    sessionId: 'session-1',
    t: translate,
    notify: () => {},
    useTabInfo: () => ({
      sidebar: { expanded: true },
      panel: { id: 'pane-1', isFloating: false },
      tab,
    }),
  })
  await harness.render()
  assert.match(harness.text(), /diff\.error/)
  assert.equal(requests[0]?.repoId, 'repo-gone')
  assert.equal(requests[0]?.cwd, undefined)
  harness.click(buttonByText(harness, 'retry'))
  await harness.flush()
  assert.match(harness.text(), /TWO/)
  assert.equal(requests.length, 2)
  assert.equal(requests[1]?.repoId, 'repo-gone')
  await harness.dispose()
})

test('discovery failures show a retryable state and keep an existing list and selection', async () => {
  const form = viewForm({ repositories: true, workspace: true, graph: true })
  const first = await mountGit({ preferenceForm: form, failRepositoryPages: [0] })
  assert.match(first.harness.text(), /error\.title/)
  assert.match(first.harness.text(), /git said no/)
  assert.equal(repositoryRows(first).length, 0)
  first.harness.click(buttonByText(first.harness, 'retry'))
  await first.harness.flush()
  assert.ok(opCount(first, 'repositories') >= 2)
  assert.ok(first.harness.findAll((element) => hasClass(element, 'dshgg-split')).length)
  await first.harness.dispose()

  const second = await mountGit({
    preferenceForm: viewForm({ repositories: true, workspace: true, graph: true }),
    repositories: {
      sessionDirectory: '/repo',
      repositories: [REPO_A, REPO_B],
      truncated: false,
    },
    failRepositoryPages: [1],
  })
  assert.equal(repositoryRows(second).length, 2)
  second.harness.click(toolbarButton(second, 'refresh'))
  await second.harness.flush()
  assert.equal(repositoryRows(second).length, 2, 'the existing list stays visible')
  assert.equal(repoRow(second, 'repo-a').props['aria-selected'], true)
  const section = repositorySection(second)
  assert.match(elementText(section), /git said no/)
  const retry = collectElements(
    section,
    (element) =>
      element.type === 'button' &&
      element.props.className !== undefined &&
      hasClass(element, 'dshgg-linkBtn') &&
      elementText(element) === 'retry',
  )[0]
  assert.ok(retry, 'the repository failure offers a retry')
  second.harness.click(retry)
  await second.harness.flush()
  assert.doesNotMatch(elementText(repositorySection(second)), /git said no/)
  await second.harness.dispose()
})

test('hiding Repositories keeps the selected repository and discovered descendants without rediscovering', async () => {
  const form = viewForm({ repositories: true, workspace: true, graph: true })
  const mounted = await mountGit({
    preferenceForm: form,
    repositories: {
      sessionDirectory: '/repo',
      repositories: [REPO_A, REPO_B],
      truncated: false,
    },
    statusPages: [STATUS_A, STATUS_B],
  })
  mounted.harness.click(repoRow(mounted, 'repo-b'))
  await mounted.harness.flush()
  assert.equal(repoRow(mounted, 'repo-b').props['aria-selected'], true)
  const beforeRepositories = opCount(mounted, 'repositories')
  const beforeStatus = opCount(mounted, 'status')

  await toggleToolbarView(mounted, 'sections.repositories')
  assert.equal(toolbarItem(mounted, 'sections.repositories').props['aria-checked'], false)
  assert.equal(opCount(mounted, 'repositories'), beforeRepositories)
  assert.equal(opCount(mounted, 'status'), beforeStatus)
  assert.equal(repoRow(mounted, 'repo-b').props['aria-selected'], true)

  await toggleToolbarView(mounted, 'sections.repositories')
  assert.equal(toolbarItem(mounted, 'sections.repositories').props['aria-checked'], true)
  assert.equal(opCount(mounted, 'repositories'), beforeRepositories)
  assert.equal(opCount(mounted, 'status'), beforeStatus)
  assert.equal(repoRow(mounted, 'repo-b').props['aria-selected'], true)
  mounted.harness.click(repoDisclosure(mounted, 'repo-a'))
  await mounted.harness.flush()
  assert.equal(repositoryRows(mounted).length, 1)
  assert.equal(repoDisclosure(mounted, 'repo-a').props['aria-expanded'], false)

  await toggleToolbarView(mounted, 'sections.repositories')
  assert.equal(opCount(mounted, 'repositories'), beforeRepositories)
  await toggleToolbarView(mounted, 'sections.repositories')
  assert.equal(opCount(mounted, 'repositories'), beforeRepositories)
  assert.equal(
    repositoryRows(mounted).length,
    1,
    'the collapse state survives hiding and re-showing Repositories',
  )
  assert.equal(repoDisclosure(mounted, 'repo-a').props['aria-expanded'], false)
  mounted.harness.click(repoDisclosure(mounted, 'repo-a'))
  await mounted.harness.flush()
  assert.equal(repositoryRows(mounted).length, 2)
  assert.equal(repoRow(mounted, 'repo-b').props['aria-selected'], true)
  await mounted.harness.dispose()
})

test('a repository-not-found answer rediscovers and does not keep addressing the stale identity', async () => {
  const form = viewForm({ repositories: true, workspace: true, graph: true })
  const mounted = await mountGit({
    preferenceForm: form,
    repositories: {
      sessionDirectory: '/repo',
      repositories: [REPO_A, REPO_B],
      truncated: false,
    },
    statusPages: [STATUS_A, STATUS_B, STATUS_A],
    failStatusPages: [1],
    failCode: 'repository-not-found',
    failMessage: 'gone',
  })
  mounted.harness.click(repoRow(mounted, 'repo-b'))
  await mounted.harness.flush()
  await mounted.harness.flush()
  assert.equal(repoRow(mounted, 'repo-a').props['aria-selected'], true)
  assert.equal(lastCall(mounted, 'status')?.repoId, 'repo-a')
  assert.equal(
    mounted.components.notifications.filter(
      (notification) => notification.text === 'repositories.missing',
    ).length,
    1,
  )
  assert.ok(lastCall(mounted, 'repositories'))
  await mounted.harness.dispose()
})

test('hiding Workspace or Commit graph closes the transient surfaces they own', async () => {
  const form = createConfigForm()
  const mounted = await mountGit({ preferenceForm: form })
  await openDiscard(mounted)
  floatingPanel(mounted.harness)
  const first = form.form.getSnapshot()
  form.publish({
    ...first,
    value: {
      ...(first.value as Record<string, unknown>),
      views: { repositories: false, workspace: false, graph: true },
    },
    revision: (first.revision ?? 0) + 1,
  })
  await mounted.harness.flush()
  await finishMotion(mounted.harness)
  assert.equal(mounted.harness.findAll((element) => element.props.role === 'alertdialog').length, 0)

  await openCommitDetails(mounted)
  commitCard(mounted.harness)
  const second = form.form.getSnapshot()
  form.publish({
    ...second,
    value: {
      ...(second.value as Record<string, unknown>),
      views: { repositories: false, workspace: false, graph: false },
    },
    revision: (second.revision ?? 0) + 1,
  })
  await mounted.harness.flush()
  await finishMotion(mounted.harness)
  assert.equal(
    mounted.harness.findAll((element) => hasClass(element, 'dshgg-commitCard')).length,
    0,
    'hiding Commit graph closes the commit details overlay',
  )
  await mounted.harness.dispose()
})
