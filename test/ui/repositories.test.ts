/**
 * Repositories partition, view visibility, repository switching and the
 * guards that keep one repository's late answers and surfaces out of another.
 */
import assert from 'node:assert/strict'
import { afterEach, test } from 'node:test'
import { createElement, type ReactElement } from 'react'
import type { RemotesResult, RepositoriesResult, RepositoryEntry } from '../../src/shared/git.ts'
import { createConfigForm, translate } from '../support/fake-ctx.ts'
import { COMMIT_DETAILS, createRepo, createStatus, HISTORY, STATUS } from '../support/fixtures.ts'
import type { TestComponent, TestElement } from '../support/types.ts'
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
  focusedElement,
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
  openRemoteMenu,
  openToolbarMenu,
  outputCard,
  pickerChip,
  pickerRows,
  remoteMenuItem,
  remotesCalls,
  repositoryRows,
  repositorySection,
  repositorySelectButton,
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
  const names: Record<string, string> = {
    'repo-a': 'alpha',
    'repo-a2': 'alpha',
    'repo-b': 'beta',
    'repo-b2': 'beta',
    'repo-deep': 'deep',
    'repo-z': 'zeta',
  }
  const name = names[repoId] ?? repoId
  const row = repositoryRows(mounted).find((candidate) => elementText(candidate).includes(name))
  assert.ok(row, `no repository row for ${repoId}`)
  return row
}

function repoSelect(mounted: MountedGit, repoId: string): TestElement {
  return repositorySelectButton(repoRow(mounted, repoId))
}

function repoSelected(mounted: MountedGit, repoId: string): boolean {
  return repoSelect(mounted, repoId).props['aria-current'] === 'true'
}

function documentFocus(): Element | null {
  return globalThis.document.activeElement
}

function activeRepoName(mounted: MountedGit): string {
  const active = repositoryRows(mounted).filter(
    (row) => repositorySelectButton(row).props.tabIndex === 0,
  )
  assert.equal(active.length, 1, 'the repository list has one roving tab stop')
  const [name] = collectElements(active[0] as TestElement, (element) =>
    hasClass(element, 'dshgg-fileName'),
  )
  assert.ok(name)
  return elementText(name)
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

/** Assert one decorative glyph's accessible and drawing contract. */
function assertDecorativeSvg(svg: TestElement, label: string): void {
  assert.equal(svg.type, 'svg', `${label} draws an inline SVG glyph`)
  assert.equal(svg.props['aria-hidden'], 'true', `${label} stays hidden from assistive technology`)
  assert.equal(svg.props.focusable, false, `${label} is not an extra tab stop`)
  assert.ok(
    collectElements(svg, (element) => element.type === 'path' || element.type === 'circle').length >
      0,
    `${label} draws at least one shape`,
  )
}

/** Assert one element contains exactly one decorative SVG glyph. */
function assertDecorativeGlyph(element: TestElement, label: string): TestElement {
  const svgs = collectElements(element, (candidate) => candidate.type === 'svg')
  assert.equal(svgs.length, 1, `${label} renders one SVG glyph`)
  const [svg] = svgs
  assert.ok(svg)
  assertDecorativeSvg(svg, label)
  return svg
}

/** A glyph's shape fingerprint, used only to compare glyph identity. */
function glyphOfSvg(svg: TestElement): string {
  return collectElements(svg, (element) => element.type === 'path')
    .map((path) => String(path.props.d))
    .join('|')
}

/** A single-glyph element's shape fingerprint. */
function glyphOf(element: TestElement): string {
  const [svg] = collectElements(element, (candidate) => candidate.type === 'svg')
  assert.ok(svg, 'the control renders its icon')
  return glyphOfSvg(svg)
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
  second.harness.act(() => {
    form.publish({
      ...snapshot,
      value: {
        ...(snapshot.value as Record<string, unknown>),
        views: { repositories: true, workspace: false, graph: true },
      },
      revision: (snapshot.revision ?? 0) + 1,
    })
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
  const [list] = collectElements(section, (element) => element.type === 'ul')
  assert.ok(list, 'the repository list keeps a semantic list element')
  assert.equal(list.props.role, 'list')
  assert.equal(list.props['aria-label'], 'sections.repositories')
  assert.equal(
    collectElements(section, (element) => element.props.role === 'option').length,
    0,
    'repository rows do not expose an option role with interactive descendants',
  )
  for (const [index, row] of rows.entries()) {
    assert.equal(row.type, 'li', 'repository rows keep one semantic list item')
    assert.equal(row.props.role, undefined)
    assert.equal(row.props.tabIndex, undefined)
    assert.notEqual(row.props['aria-disabled'], 'true')
    assert.ok(hasClass(row, 'dshgg-row'), 'repository rows keep the shared compact row')
    const select = repositorySelectButton(row)
    assert.equal(select.props['aria-current'], index === 0 ? 'true' : undefined)
    assert.equal(
      select.props.tabIndex,
      index === 0 ? 0 : -1,
      'repository rows share one roving tab stop on the active row',
    )
    assert.equal(select.props.disabled, false)
    assert.equal(
      collectElements(select, (element) => element !== select && element.type === 'button').length,
      0,
      'the selection control has no interactive descendants',
    )
    assert.ok(
      collectElements(row, (element) => element.type === 'button').length >= 2,
      'row disclosure and action controls stay siblings of the selection control',
    )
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
  assert.equal(repoSelected(mounted, 'repo-a'), true)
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
  for (const { icon, svg } of icons) {
    assert.equal(icon.props['aria-hidden'], 'true', 'the repository icon slot is decorative')
    assertDecorativeSvg(svg, 'a repository row glyph')
    assert.equal(svg.props.width, 16)
    assert.equal(svg.props.height, 16)
    assert.equal(svg.props.fill, 'currentColor')
    assert.equal(svg.props.stroke, 'none')
  }
  const glyphs = icons.map(({ svg }) => glyphOfSvg(svg))
  assert.notEqual(glyphs[0], glyphs[1], 'the selected row uses a distinct repository glyph')
  assert.equal(glyphs[1], glyphs[2], 'unselected rows share one repository glyph')
  await mounted.harness.dispose()
})

test('submodule and worktree repositories keep their own glyphs while selection tints them', async () => {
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
  const glyphOfRow = (row: TestElement): string => glyphOf(repoIconParts(row).icon)
  const selectedGlyph = glyphOfRow(rowByText('alpha'))
  const submoduleGlyph = glyphOfRow(rowByText('sub'))
  const worktreeGlyph = glyphOfRow(rowByText('linked'))
  assert.notEqual(selectedGlyph, submoduleGlyph, 'a submodule uses its own glyph')
  assert.notEqual(submoduleGlyph, worktreeGlyph, 'a linked worktree uses its own glyph')
  assert.notEqual(selectedGlyph, worktreeGlyph, 'repository kinds keep distinct glyphs')
  for (const row of repositoryRows(mounted)) {
    const { icon } = repoIconParts(row)
    assert.equal(icon.props['aria-hidden'], 'true', 'every repository icon slot is decorative')
    assertDecorativeGlyph(icon, 'a repository kind glyph')
  }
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
  assert.equal(repositorySelectButton(selected).props['aria-current'], 'true')
  assert.equal(
    collectElements(selected, (element) => hasClass(element, 'dshgg-repoSelectedIcon')).length,
    1,
    'a selected submodule keeps its archive glyph and takes the selected tone',
  )
  assert.equal(
    glyphOfRow(selected),
    submoduleGlyph,
    'selecting a submodule keeps its own kind glyph',
  )
  assert.notEqual(
    glyphOfRow(rowByText('alpha')),
    selectedGlyph,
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
  assert.equal(repoSelected(mounted, 'repo-a'), true)
  assert.equal(opCount(mounted, 'status'), initialStatus, 'collapsing does not reload a repository')

  mounted.harness.click(toolbarButton(mounted, 'refresh'))
  await mounted.harness.flush()
  await mounted.harness.flush()
  assert.deepEqual(rowNames(), ['alpha', 'beta'], 'a refresh keeps the collapse state')
  assert.equal(repoDisclosure(mounted, 'repo-b').props['aria-expanded'], false)

  mounted.harness.click(repoRow(mounted, 'repo-b'))
  await mounted.harness.flush()
  assert.equal(repoSelected(mounted, 'repo-b'), true)
  const before = opCount(mounted, 'status')
  mounted.harness.click(repoDisclosure(mounted, 'repo-b'))
  await mounted.harness.flush()
  assert.deepEqual(rowNames(), ['alpha', 'beta', 'deep'])
  assert.equal(repoDisclosure(mounted, 'repo-b').props['aria-expanded'], true)
  assert.equal(repoSelected(mounted, 'repo-b'), true)
  assert.equal(opCount(mounted, 'status'), before)

  mounted.harness.click(repoDisclosure(mounted, 'repo-b'))
  await mounted.harness.flush()
  assert.deepEqual(rowNames(), ['alpha', 'beta'])
  assert.equal(repoDisclosure(mounted, 'repo-b').props['aria-expanded'], false)
  assert.equal(repoSelected(mounted, 'repo-b'), true)

  mounted.harness.click(repoDisclosure(mounted, 'repo-a'))
  await mounted.harness.flush()
  assert.deepEqual(
    rowNames(),
    ['alpha', 'beta'],
    'a collapsed ancestor keeps the selected repository visible',
  )
  assert.equal(repoDisclosure(mounted, 'repo-a').props['aria-expanded'], true)
  assert.equal(repoSelected(mounted, 'repo-b'), true)

  mounted.harness.click(repoSelect(mounted, 'repo-a'))
  await mounted.harness.flush()
  assert.equal(repoSelected(mounted, 'repo-a'), true)
  const afterSelectAlpha = opCount(mounted, 'status')
  mounted.harness.click(repoDisclosure(mounted, 'repo-a'))
  await mounted.harness.flush()
  assert.deepEqual(rowNames(), ['alpha'], 'a collapsed ancestor hides its whole subtree')
  assert.equal(repoDisclosure(mounted, 'repo-a').props['aria-expanded'], false)
  assert.equal(opCount(mounted, 'status'), afterSelectAlpha)

  mounted.harness.click(repoDisclosure(mounted, 'repo-a'))
  await mounted.harness.flush()
  assert.deepEqual(
    rowNames(),
    ['alpha', 'beta'],
    'expanding an ancestor preserves the collapse state of its descendants',
  )
  assert.equal(repoDisclosure(mounted, 'repo-b').props['aria-expanded'], false)
  assert.equal(repoSelected(mounted, 'repo-a'), true)

  mounted.harness.click(repoSelect(mounted, 'repo-b'))
  await mounted.harness.flush()
  assert.equal(repoSelected(mounted, 'repo-b'), true)
  const afterReselect = opCount(mounted, 'status')
  mounted.harness.click(repoDisclosure(mounted, 'repo-b'))
  await mounted.harness.flush()
  assert.deepEqual(rowNames(), ['alpha', 'beta', 'deep'])
  assert.equal(repoDisclosure(mounted, 'repo-b').props['aria-expanded'], true)
  assert.equal(repoSelected(mounted, 'repo-b'), true)
  assert.equal(opCount(mounted, 'status'), afterReselect)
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
  assert.equal(repoSelected(mounted, 'repo-b'), true)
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
  const syncButton = syncButtons[0]
  const publishButton = publishButtons[0]
  assert.ok(syncButton, 'the selected row renders its Sync action')
  assert.ok(publishButton, 'the publish row renders its Publish action')
  const syncSvgs = collectElements(syncButton, (element) => element.type === 'svg')
  const publishSvgs = collectElements(publishButton, (element) => element.type === 'svg')
  assert.ok(syncSvgs.length > 0, 'the row Sync action renders its glyph')
  assert.ok(publishSvgs.length > 0, 'the row Publish action renders its glyph')
  for (const svg of [...syncSvgs, ...publishSvgs]) {
    assertDecorativeSvg(svg, 'the adaptive row action glyph')
  }
  assert.notEqual(
    glyphOfSvg(syncSvgs[0] as TestElement),
    glyphOfSvg(publishSvgs[0] as TestElement),
    'Sync and Publish use distinct adaptive action glyphs',
  )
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
  for (const [repoId, button] of [
    ['repo-a', syncButton('repo-a')],
    ['repo-b', syncButton('repo-b')],
  ] as const) {
    const [status] = collectElements(button, (element) => hasClass(element, 'dshgg-syncStatus'))
    assert.ok(status, `${repoId} keeps the shared divergence display`)
    const items = collectElements(status, (element) => hasClass(element, 'dshgg-syncItem'))
    assert.deepEqual(
      items.map((item) => item.props.title),
      ['branch.ahead', 'branch.behind'],
      `${repoId} labels the ahead arrow before the behind arrow`,
    )
    const glyphs = collectElements(button, (element) => element.type === 'svg')
    assert.equal(glyphs.length, 3, `${repoId} renders the action glyph and both arrows`)
    for (const svg of glyphs) assertDecorativeSvg(svg, `${repoId} action glyph`)
    assert.equal(
      new Set(glyphs.map((svg) => glyphOfSvg(svg))).size,
      3,
      `${repoId} draws the action and both arrows with distinct glyphs`,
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
  assert.equal(repoSelected(mounted, 'repo-b'), true)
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
  assert.equal(repoSelected(mounted, 'repo-b'), true)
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

test('the keyboard context-menu gesture on a repository row opens the same actions menu', async () => {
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
  mounted.harness.keydown(repoSelect(mounted, 'repo-a'), { key: 'ContextMenu' })
  await mounted.harness.flush()
  assert.equal(repoMenuButton(mounted, 'repo-a').props['aria-expanded'], true)
  assert.ok(
    collectElements(
      repositorySection(mounted),
      (element) => hasClass(element, 'dshgg-menuItem') && elementText(element) === 'scm.fetch',
    ).length > 0,
    'the keyboard context gesture opens the row actions',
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
  const selectB = repoSelect(mounted, 'repo-b')
  mounted.harness.focus(selectB)
  assert.equal(focusedElement(), selectB, 'focus lands on the row selection control')
  assert.equal(documentFocus(), selectB.domNode, 'document.activeElement follows that focus')
  mounted.harness.keydown(selectB, { key: 'Enter' })
  await mounted.harness.flush()
  assert.equal(repoSelected(mounted, 'repo-b'), true)
  assert.equal(
    focusedElement(),
    repoSelect(mounted, 'repo-b'),
    'Enter keeps focus on the repository it switches to',
  )
  const selectA = repoSelect(mounted, 'repo-a')
  mounted.harness.focus(selectA)
  mounted.harness.keydown(selectA, { key: ' ' })
  await mounted.harness.flush()
  assert.equal(repoSelected(mounted, 'repo-a'), true)
  assert.equal(
    focusedElement(),
    repoSelect(mounted, 'repo-a'),
    'Space keeps focus on the repository it switches to',
  )
  await mounted.harness.dispose()
})

test('pointer clicks bubble from a row name to its selection control', async () => {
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
  const [name] = collectElements(repoRow(mounted, 'repo-b'), (element) =>
    hasClass(element, 'dshgg-fileName'),
  )
  assert.ok(name, 'the row renders its name label')
  mounted.harness.click(name)
  await mounted.harness.flush()
  assert.equal(
    repoSelected(mounted, 'repo-b'),
    true,
    'a click on the non-interactive name bubbles to the row selection button',
  )
  await mounted.harness.dispose()
})

test('repository rows use one roving tab stop with arrow, Home, End and Left/Right navigation', async () => {
  const form = viewForm({ repositories: true, workspace: true, graph: true })
  const selectedB: RepositoryEntry = {
    ...REPO_B,
    repoId: 'repo-b',
    name: 'beta',
    relativePath: 'sub',
    root: '/repo/sub',
  }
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
      repositories: [REPO_A, selectedB, deep],
      truncated: false,
    },
    statusPages: [STATUS_A, STATUS_B],
    historyPages: [HISTORY_A, HISTORY_B],
  })
  assert.equal(activeRepoName(mounted), 'alpha')
  mounted.harness.focus(repoSelect(mounted, 'repo-a'))
  assert.equal(focusedElement(), repoSelect(mounted, 'repo-a'))

  const press = async (key: string, event: { preventDefault?: () => void } = {}): Promise<void> => {
    const active = focusedElement()
    assert.ok(active, 'a repository row control holds focus before the key')
    mounted.harness.keydown(active, { ...event, key })
    await mounted.harness.flush()
  }

  let prevented = false
  await press('ArrowDown', {
    preventDefault: () => {
      prevented = true
    },
  })
  assert.ok(prevented, 'arrow keys stay inside the repository list')
  assert.equal(activeRepoName(mounted), 'beta')
  assert.equal(focusedElement(), repoSelect(mounted, 'repo-b'), 'ArrowDown moves focus')
  assert.equal(documentFocus(), repoSelect(mounted, 'repo-b').domNode)
  assert.equal(repoSelected(mounted, 'repo-a'), true, 'moving the active row does not select it')

  await press('End')
  assert.equal(activeRepoName(mounted), 'deep')
  assert.equal(focusedElement(), repoSelect(mounted, 'repo-deep'))

  await press('Home')
  assert.equal(activeRepoName(mounted), 'alpha')
  assert.equal(focusedElement(), repoSelect(mounted, 'repo-a'))

  await press('ArrowRight')
  assert.equal(activeRepoName(mounted), 'beta')
  assert.equal(focusedElement(), repoSelect(mounted, 'repo-b'))

  await press('ArrowLeft')
  assert.equal(repoDisclosure(mounted, 'repo-b').props['aria-expanded'], false)
  assert.equal(repoSelect(mounted, 'repo-b').props['aria-expanded'], false)
  assert.equal(
    focusedElement(),
    repoSelect(mounted, 'repo-b'),
    'collapsing a row in place leaves focus on it',
  )
  assert.deepEqual(
    repositoryRows(mounted).map((row) => {
      const [name] = collectElements(row, (element) => hasClass(element, 'dshgg-fileName'))
      assert.ok(name)
      return elementText(name)
    }),
    ['alpha', 'beta'],
    'ArrowLeft collapses an expanded row in place',
  )

  await press('ArrowLeft')
  assert.equal(
    activeRepoName(mounted),
    'alpha',
    'ArrowLeft from a collapsed row moves to its parent',
  )
  assert.equal(focusedElement(), repoSelect(mounted, 'repo-a'))

  await press('ArrowRight')
  assert.equal(activeRepoName(mounted), 'beta')
  assert.equal(focusedElement(), repoSelect(mounted, 'repo-b'))
  await press('ArrowRight')
  assert.equal(repoDisclosure(mounted, 'repo-b').props['aria-expanded'], true)
  assert.equal(activeRepoName(mounted), 'beta', 'ArrowRight expands a collapsed row in place')
  assert.equal(
    focusedElement(),
    repoSelect(mounted, 'repo-b'),
    'expanding in place leaves focus on the row',
  )

  await press('ArrowDown')
  assert.equal(activeRepoName(mounted), 'deep')
  assert.equal(focusedElement(), repoSelect(mounted, 'repo-deep'))
  await press('ArrowLeft')
  assert.equal(activeRepoName(mounted), 'beta', 'ArrowLeft from a leaf moves to its parent')
  assert.equal(focusedElement(), repoSelect(mounted, 'repo-b'))

  await press('ArrowUp')
  assert.equal(activeRepoName(mounted), 'alpha')
  assert.equal(focusedElement(), repoSelect(mounted, 'repo-a'))
  await mounted.harness.dispose()
})

test('only the active repository row exposes its sync and menu actions to Tab', async () => {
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
    syncActions: { 'repo-a': 'sync', 'repo-b': 'sync', 'repo-deep': 'sync' },
  })
  const actionTabIndexes = (): number[] =>
    ['repo-a', 'repo-b', 'repo-deep'].flatMap((repoId) => [
      buttonInside(repoRow(mounted, repoId), 'remote.sync').props.tabIndex as number,
      repoMenuButton(mounted, repoId).props.tabIndex as number,
    ])
  assert.deepEqual(actionTabIndexes(), [0, 0, -1, -1, -1, -1])

  const selectA = repoSelect(mounted, 'repo-a')
  mounted.harness.focus(selectA)
  mounted.harness.keydown(selectA, { key: 'ArrowDown' })
  await mounted.harness.flush()
  assert.equal(activeRepoName(mounted), 'beta')
  assert.deepEqual(
    actionTabIndexes(),
    [-1, -1, 0, 0, -1, -1],
    'moving the active row moves its action buttons into the Tab order',
  )
  mounted.harness.focus(buttonInside(repoRow(mounted, 'repo-b'), 'remote.sync'))
  assert.equal(
    focusedElement(),
    buttonInside(repoRow(mounted, 'repo-b'), 'remote.sync'),
    'the active row actions are reachable controls',
  )
  await mounted.harness.dispose()
})

test('shared icon buttons and menu triggers keep the native Tab order by default', async () => {
  const mounted = await mountGit()
  assert.equal(toolbarButton(mounted, 'refresh').props.tabIndex, undefined)
  assert.equal(toolbarButton(mounted, 'menu.more').props.tabIndex, undefined)
  await mounted.harness.dispose()
})

test('a row context menu opens from its selection control and Escape bubbles from a focused menu item', async () => {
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
  const select = repoSelect(mounted, 'repo-a')
  mounted.harness.focus(select)
  let prevented = false
  mounted.harness.contextmenu(select, {
    clientX: 12,
    clientY: 34,
    preventDefault: () => {
      prevented = true
    },
  })
  await mounted.harness.flush()
  assert.ok(prevented, 'the context-menu gesture is consumed')
  const trigger = repoMenuButton(mounted, 'repo-a')
  assert.equal(trigger.props['aria-expanded'], true, 'the context menu bubbles to the row')
  const [item] = collectElements(
    repositorySection(mounted),
    (element) =>
      element.type === 'button' &&
      hasClass(element, 'dshgg-menuItem') &&
      elementText(element) === 'scm.fetch',
  )
  assert.ok(item, 'the row menu offers its commands')
  mounted.harness.focus(item)
  assert.equal(focusedElement(), item, 'a menu item can hold focus')
  const fetches = opCount(mounted, 'fetch')
  mounted.harness.keydown(item, { key: 'Escape' })
  await mounted.harness.flush()
  assert.equal(trigger.props['aria-expanded'], false, 'Escape closes the row menu')
  assert.equal(
    collectElements(repositorySection(mounted), (element) => hasClass(element, 'dshgg-menuItem'))
      .length,
    0,
    'the menu rows are gone after Escape',
  )
  assert.equal(
    focusedElement(),
    repoMenuButton(mounted, 'repo-a'),
    'closing the menu returns focus to its trigger',
  )
  assert.equal(opCount(mounted, 'fetch'), fetches, 'Escape runs no menu command')
  await mounted.harness.dispose()
})

test('Escape from a focused control inside a details card bubbles to the panel', async () => {
  const mounted = await mountGit({
    preferenceForm: viewForm({ repositories: true, workspace: true, graph: true }),
  })
  await openCommitDetails(mounted)
  const back = buttonByLabel(mounted.harness, 'commitDetails.back')
  mounted.harness.focus(back)
  assert.equal(focusedElement(), back, 'the card control takes focus')
  let prevented = false
  let stopped = false
  mounted.harness.keydown(back, {
    key: 'Escape',
    preventDefault: () => {
      prevented = true
    },
    stopPropagation: () => {
      stopped = true
    },
  })
  await mounted.harness.flush()
  assert.ok(prevented && stopped, 'the panel consumes Escape from the focused control')
  const [leaving] = mounted.harness.findAll((element) => hasClass(element, 'dshgg-commitMotion'))
  assert.ok(leaving, 'the details card starts its leave transition')
  assert.equal(leaving.props['data-phase'], 'leave')
  await finishMotion(mounted.harness)
  assert.equal(
    mounted.harness.findAll((element) => hasClass(element, 'dshgg-commitMotion')).length,
    0,
  )
  assert.equal(
    focusedElement(),
    null,
    'removing the focused card returns focus to the document body',
  )
  await mounted.harness.dispose()
})

test('selecting a repository under a collapsed ancestor expands its ancestors automatically', async () => {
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
  mounted.harness.click(repoDisclosure(mounted, 'repo-a'))
  await mounted.harness.flush()
  assert.equal(repositoryRows(mounted).length, 1)
  assert.equal(repoDisclosure(mounted, 'repo-a').props['aria-expanded'], false)

  mounted.harness.click(pickerChip(mounted))
  await mounted.harness.flush()
  const betaChoice = pickerRows(mounted, 'sections.repositories').find((row) =>
    elementText(row).includes('beta'),
  )
  assert.ok(betaChoice, 'the toolbar picker offers the nested repository')
  mounted.harness.click(betaChoice)
  await mounted.harness.flush()
  await mounted.harness.flush()
  assert.equal(repoSelected(mounted, 'repo-b'), true)
  assert.equal(
    repoDisclosure(mounted, 'repo-a').props['aria-expanded'],
    true,
    'the selected repository makes its collapsed ancestor visible',
  )
  assert.equal(repositoryRows(mounted).length, 2)
  await mounted.harness.dispose()
})

test('manual refresh reloads repositories and falls back once when the selection disappears', async () => {
  const form = viewForm({ repositories: true, workspace: true, graph: true })
  const mounted = await mountGit({
    preferenceForm: form,
    repositoryPages: pages([REPO_A, REPO_B], [REPO_A], [REPO_A], []),
  })
  assert.equal(repositoryRows(mounted).length, 2)
  mounted.harness.click(repoRow(mounted, 'repo-b'))
  await mounted.harness.flush()
  assert.equal(repoSelected(mounted, 'repo-b'), true)
  assert.equal(lastCall(mounted, 'status')?.repoId, 'repo-b')

  mounted.harness.click(toolbarButton(mounted, 'refresh'))
  await mounted.harness.flush()
  await mounted.harness.flush()
  assert.equal(repositoryRows(mounted).length, 1)
  assert.equal(repoSelected(mounted, 'repo-a'), true)
  assert.equal(
    mounted.components.notifications.filter(
      (notification) => notification.text === 'repositories.missing',
    ).length,
    1,
  )
  assert.equal(lastCall(mounted, 'status')?.repoId, 'repo-a')

  // A later discovery that still lists the fallback selection does not report
  // the previous loss again.
  mounted.harness.click(toolbarButton(mounted, 'refresh'))
  await mounted.harness.flush()
  await mounted.harness.flush()
  assert.equal(repoSelected(mounted, 'repo-a'), true)
  assert.equal(
    mounted.components.notifications.filter(
      (notification) => notification.text === 'repositories.missing',
    ).length,
    1,
  )

  // The replacement selection is then removed too: it reports that loss once
  // and falls back to the empty no-repository state.
  mounted.harness.click(toolbarButton(mounted, 'refresh'))
  await mounted.harness.flush()
  await mounted.harness.flush()
  assert.equal(repositoryRows(mounted).length, 0)
  assert.equal(
    mounted.components.notifications.filter(
      (notification) => notification.text === 'repositories.missing',
    ).length,
    2,
  )
  assert.match(mounted.harness.text(), /noRepo\.title/)
  await mounted.harness.dispose()
})

test('a plugin restart rediscovers once and retries a failed request, keeping the selection, draft and open details', async () => {
  const form = viewForm({ repositories: true, workspace: true, graph: true })
  const mounted = await mountGit({
    preferenceForm: form,
    repositories: {
      sessionDirectory: '/repo',
      repositories: [REPO_A],
      truncated: false,
    },
    repositoryPages: pages([REPO_A], [{ ...REPO_A, repoId: 'repo-a2' }]),
    statusPages: [STATUS_A],
    failStatusPages: [1],
    failCode: 'repository-not-found',
    failMessage: 'That repository is no longer available.',
    watchState: () => ({ watching: false, worktree: 0, references: 0 }),
    historyPages: [HISTORY_A],
    commitDetails: COMMIT_DETAILS,
  })
  await mounted.harness.flush()
  assert.equal(repoSelected(mounted, 'repo-a'), true)
  mounted.harness.change(commitBox(mounted.harness), 'Draft survives')
  await mounted.harness.flush()
  await openCommitDetails(mounted)
  commitCard(mounted.harness)

  // The Host has restarted: the next read carries the old identity and fails
  // as unavailable, while discovery lists the same root under its new identity.
  mounted.harness.runIntervals()
  await mounted.harness.flush()
  await mounted.harness.flush()

  assert.equal(
    mounted.components.notifications.filter(
      (notification) => notification.text === 'repositories.missing',
    ).length,
    0,
    'the same repository root with a new identity is not reported as missing',
  )
  assert.equal(repositoryRows(mounted).length, 1)
  assert.equal(repoSelected(mounted, 'repo-a2'), true)
  assert.equal(commitBox(mounted.harness)?.props.value, 'Draft survives')
  assert.ok(commitCard(mounted.harness), 'the open details card stays mounted across the restart')
  assert.equal(
    mounted.calls.filter((call) => call.op === 'repositories').length,
    2,
    'the failed read triggers one rediscovery',
  )
  assert.equal(lastCall(mounted, 'status')?.repoId, 'repo-a2')
  assert.equal(lastCall(mounted, 'history')?.repoId, 'repo-a2')
  await mounted.harness.dispose()
})

test('a failed old identity retries with the new identity and superseded reads cannot invalidate the selection', async (t) => {
  const statusGate = deferred()
  const remotesGate = deferred()
  t.after(() => {
    statusGate.release()
    remotesGate.release()
  })
  const mounted = await mountGit({
    preferenceForm: viewForm({ repositories: true, workspace: true, graph: true }),
    repositories: {
      sessionDirectory: '/repo',
      repositories: [REPO_A],
      truncated: false,
    },
    repositoryPages: pages([REPO_A], [{ ...REPO_A, repoId: 'repo-a2' }]),
    statusPages: [STATUS_A, STATUS_A, STATUS_A],
    failStatusPages: [1],
    failRemotesPages: [0],
    failCode: 'repository-not-found',
    failMessage: 'That repository is no longer available.',
    watchState: () => ({ watching: false, worktree: 0, references: 0 }),
    statusGates: [undefined, statusGate.promise],
    remotesGates: [remotesGate.promise],
    historyPages: [HISTORY_A],
  })
  await mounted.harness.flush()
  mounted.harness.change(commitBox(mounted.harness), 'Draft survives')
  await mounted.harness.flush()

  // The fallback status poll and the remote-menu read are both sent with the
  // old Host identity before either answer arrives.
  mounted.harness.runIntervals()
  await mounted.harness.flush()
  await openRemoteMenu(mounted)
  const statusRequests = mounted.calls.filter((call) => call.op === 'status')
  assert.equal(statusRequests.length, 2)
  assert.equal(statusRequests[1]?.repoId, 'repo-a')
  const remotesRequests = mounted.calls.filter((call) => call.op === 'remotes')
  assert.equal(remotesRequests.length, 1)
  assert.equal(remotesRequests[0]?.repoId, 'repo-a')

  // The first failure rediscovers the same root under its new identity,
  // selects it and retries the read without a missing notice.
  statusGate.release()
  await mounted.harness.flush()
  await mounted.harness.flush()
  assert.equal(repoSelected(mounted, 'repo-a2'), true)
  assert.equal(lastCall(mounted, 'status')?.repoId, 'repo-a2')
  assert.equal(
    mounted.calls.filter((call) => call.op === 'repositories').length,
    2,
    'the first failure triggers one rediscovery',
  )
  assert.equal(
    mounted.components.notifications.filter(
      (notification) => notification.text === 'repositories.missing',
    ).length,
    0,
  )
  assert.equal(commitBox(mounted.harness)?.props.value, 'Draft survives')

  // The read that was in flight with the old identity is superseded when the
  // selection gains its new identity and is refreshed with the current one; it
  // cannot trigger another rediscovery or invalidate the selection or draft.
  remotesGate.release()
  await mounted.harness.flush()
  await mounted.harness.flush()
  assert.equal(lastCall(mounted, 'remotes')?.repoId, 'repo-a2')
  assert.equal(
    mounted.calls.filter((call) => call.op === 'repositories').length,
    2,
    'the superseded old-identity read triggers no second rediscovery',
  )
  assert.equal(
    mounted.components.notifications.filter(
      (notification) => notification.text === 'repositories.missing',
    ).length,
    0,
  )
  assert.equal(repoSelected(mounted, 'repo-a2'), true)
  assert.equal(commitBox(mounted.harness)?.props.value, 'Draft survives')
  await mounted.harness.dispose()
})

test('a late repository-not-found from a repository the panel already left does not rediscover or disturb the selection', async (t) => {
  const statusGate = deferred()
  t.after(() => statusGate.release())
  const mounted = await mountGit({
    preferenceForm: viewForm({ repositories: true, workspace: true, graph: true }),
    repositories: {
      sessionDirectory: '/repo',
      repositories: [REPO_A, REPO_B],
      truncated: false,
    },
    statusPages: [STATUS_A, STATUS_B],
    statusGates: [statusGate.promise, undefined],
    failStatusPages: [0],
    failCode: 'repository-not-found',
    failMessage: 'That repository is no longer available.',
    watchState: () => ({ watching: false, worktree: 0, references: 0 }),
    historyPages: [HISTORY_A, HISTORY_B],
  })
  await mounted.harness.flush()
  assert.equal(repoSelected(mounted, 'repo-a'), true)
  assert.equal(opCount(mounted, 'repositories'), 1)

  mounted.harness.click(repoRow(mounted, 'repo-b'))
  await mounted.harness.flush()
  await mounted.harness.flush()
  assert.equal(repoSelected(mounted, 'repo-b'), true)
  assert.equal(lastCall(mounted, 'status')?.repoId, 'repo-b')
  mounted.harness.change(commitBox(mounted.harness), 'Draft B')
  await mounted.harness.flush()
  const statusesBefore = mounted.calls.filter((call) => call.op === 'status').length

  statusGate.release()
  await mounted.harness.flush()
  await mounted.harness.flush()
  assert.equal(
    opCount(mounted, 'repositories'),
    1,
    'the late failure of the abandoned repository triggers no rediscovery',
  )
  assert.equal(repoSelected(mounted, 'repo-b'), true)
  assert.equal(lastCall(mounted, 'status')?.repoId, 'repo-b')
  assert.equal(
    mounted.calls.filter((call) => call.op === 'status').length,
    statusesBefore,
    'the abandoned repository is not retried',
  )
  assert.equal(commitBox(mounted.harness)?.props.value, 'Draft B')
  assert.equal(
    mounted.components.notifications.filter(
      (notification) => notification.text === 'repositories.missing',
    ).length,
    0,
  )
  await mounted.harness.dispose()
})

test('concurrent repository-not-found failures share one rediscovery and all retry with the new identity', async (t) => {
  const firstDetailsGate = deferred()
  const secondDetailsGate = deferred()
  const rediscoveryGate = deferred()
  t.after(() => {
    firstDetailsGate.release()
    secondDetailsGate.release()
    rediscoveryGate.release()
  })
  const mounted = await mountGit({
    preferenceForm: viewForm({ repositories: true, workspace: true, graph: true }),
    repositories: {
      sessionDirectory: '/repo',
      repositories: [REPO_A],
      truncated: false,
    },
    repositoryPages: pages([REPO_A], [{ ...REPO_A, repoId: 'repo-a2' }]),
    repositoryGates: [undefined, rediscoveryGate.promise],
    statusPages: [STATUS_A],
    historyPages: [HISTORY],
    commitDetails: COMMIT_DETAILS,
    commitDetailsGates: [firstDetailsGate.promise, secondDetailsGate.promise],
    failCommitDetailsPages: [0, 1],
    failCode: 'repository-not-found',
    failMessage: 'That repository is no longer available.',
    watchState: () => ({ watching: false, worktree: 0, references: 0 }),
  })
  await mounted.harness.flush()
  assert.equal(repoSelected(mounted, 'repo-a'), true)
  mounted.harness.change(commitBox(mounted.harness), 'Draft survives')
  await mounted.harness.flush()
  const commits = graphRows(mounted.harness)
  assert.ok(commits.length >= 2, 'the graph lists two commits to expand')
  mounted.harness.click(commits[0] as TestElement)
  await mounted.harness.flush()
  mounted.harness.click(commits[1] as TestElement)
  await mounted.harness.flush()
  const failedReads = mounted.calls.filter((call) => call.op === 'commit-details')
  assert.equal(failedReads.length, 2)
  assert.deepEqual(
    failedReads.map((call) => call.repoId),
    ['repo-a', 'repo-a'],
    'both concurrent reads carry the plugin instance old identity',
  )

  // The first failure starts the shared rediscovery, which stays pending.
  firstDetailsGate.release()
  await mounted.harness.flush()
  assert.equal(
    mounted.calls.filter((call) => call.op === 'repositories').length,
    2,
    'the first failure starts one rediscovery',
  )

  // The second concurrent failure joins that in-flight rediscovery instead of
  // starting another one.
  secondDetailsGate.release()
  await mounted.harness.flush()
  assert.equal(
    mounted.calls.filter((call) => call.op === 'repositories').length,
    2,
    'the second concurrent failure reuses the in-flight rediscovery',
  )

  rediscoveryGate.release()
  await mounted.harness.flush()
  await mounted.harness.flush()

  const detailsCalls = mounted.calls.filter((call) => call.op === 'commit-details')
  assert.equal(
    detailsCalls.filter((call) => call.repoId === 'repo-a').length,
    2,
    'each failed read is sent with the old identity once',
  )
  assert.equal(
    detailsCalls.filter((call) => call.repoId === 'repo-a2').length,
    2,
    'each failed read retries exactly once with the new identity',
  )
  assert.equal(detailsCalls.length, 4)
  assert.equal(
    mounted.calls.filter((call) => call.op === 'repositories').length,
    2,
    'concurrent failures cause only one rediscovery in total',
  )
  assert.equal(repoSelected(mounted, 'repo-a2'), true)
  assert.equal(commitBox(mounted.harness)?.props.value, 'Draft survives')
  assert.ok(
    mounted.harness.findAll((element) => hasClass(element, 'dshgg-graphChange')).length > 0,
    'both retried commit reads answer and expand their files',
  )
  assert.equal(
    mounted.components.notifications.filter(
      (notification) => notification.text === 'repositories.missing',
    ).length,
    0,
  )
  await mounted.harness.dispose()
})

test('a plugin restart keeps selection and repository disclosure state by canonical root', async () => {
  const mounted = await mountGit({
    preferenceForm: viewForm({ repositories: true, workspace: true, graph: true }),
    repositoryPages: pages(
      [REPO_A, REPO_B],
      [
        { ...REPO_A, repoId: 'repo-a2' },
        { ...REPO_B, repoId: 'repo-b2' },
      ],
    ),
    statusPages: [STATUS_A],
    historyPages: [HISTORY_A],
  })
  await mounted.harness.flush()
  mounted.harness.click(repoDisclosure(mounted, 'repo-a'))
  await mounted.harness.flush()
  assert.equal(repositoryRows(mounted).length, 1)
  assert.equal(repoDisclosure(mounted, 'repo-a').props['aria-expanded'], false)

  mounted.harness.click(toolbarButton(mounted, 'refresh'))
  await mounted.harness.flush()
  await mounted.harness.flush()
  assert.equal(repositoryRows(mounted).length, 1)
  assert.equal(repoDisclosure(mounted, 'repo-a').props['aria-expanded'], false)
  assert.equal(repoSelected(mounted, 'repo-a2'), true)
  assert.equal(
    mounted.components.notifications.filter(
      (notification) => notification.text === 'repositories.missing',
    ).length,
    0,
  )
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
  assert.equal(repoSelected(mounted, 'repo-b'), true)
  assert.equal(repoSelected(mounted, 'repo-a'), false)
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
  assert.deepEqual(stage?.entries, [{ path: 'only-b.txt' }])

  mounted.harness.change(commitBox(mounted.harness), 'Draft B')
  await mounted.harness.flush()
  mounted.harness.click(repoRow(mounted, 'repo-a'))
  await mounted.harness.flush()
  assert.equal(commitBox(mounted.harness)?.props.value, 'Draft A')
  await mounted.harness.dispose()
})

test('switching repositories keeps the live subscription and unmount releases its current target', async () => {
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
  const watches = mounted.calls.filter((call) => call.op === 'watch')
  assert.ok(watches.length > 0, 'the panel subscribes to the first repository')
  const panel = watches[0]?.panel
  assert.equal(typeof panel, 'string')
  assert.ok(
    watches.every((call) => call.panel === panel),
    'the panel keeps one identity',
  )
  assert.equal(lastCall(mounted, 'watch')?.repoId, 'repo-a')
  assert.equal(opCount(mounted, 'unwatch'), 0)

  mounted.harness.click(repoRow(mounted, 'repo-b'))
  await mounted.harness.flush()
  assert.equal(lastCall(mounted, 'watch')?.repoId, 'repo-b')
  assert.equal(lastCall(mounted, 'watch')?.panel, panel)
  assert.equal(
    opCount(mounted, 'unwatch'),
    0,
    'switching repositories sends the new watch without a stale release',
  )

  await mounted.harness.dispose()
  const releases = mounted.calls.filter((call) => call.op === 'unwatch')
  assert.equal(releases.length, 1, 'unmounting releases the subscription once')
  assert.equal(releases[0]?.panel, panel)
  assert.equal(releases[0]?.repoId, 'repo-b', 'the release names the current subscription target')
})

test('a running write disables switching but keeps repository disclosures usable and hiding Repositories does not rediscover', async () => {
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
  assert.equal(
    repoRow(mounted, 'repo-b').props['aria-disabled'],
    undefined,
    'a busy row is not marked wholly disabled because its disclosure stays available',
  )
  assert.equal(repoRow(mounted, 'repo-b').props['data-busy'], 'true')
  assert.equal(repoSelect(mounted, 'repo-b').props.disabled, true)
  assert.equal(repoSelect(mounted, 'repo-b').props.tabIndex, -1)
  assert.equal(repoMenuButton(mounted, 'repo-b').props.disabled, true)
  assert.equal(repoMenuButton(mounted, 'repo-b').props.tabIndex, -1)
  assert.equal(
    buttonInside(repoRow(mounted, 'repo-b'), 'remote.sync').props.disabled,
    true,
    'a running write also disables the row sync action',
  )
  assert.equal(
    buttonInside(repoRow(mounted, 'repo-b'), 'remote.sync').props.tabIndex,
    -1,
    'a running write also removes the row actions from the Tab order',
  )
  const busyDisclosure = repoDisclosure(mounted, 'repo-a')
  assert.notEqual(
    busyDisclosure.props.disabled,
    true,
    'a running write leaves the disclosure enabled',
  )
  assert.equal(
    busyDisclosure.props.tabIndex,
    0,
    'a running write makes the disclosure keyboard-reachable',
  )
  mounted.harness.click(repoRow(mounted, 'repo-b'))
  await mounted.harness.flush()
  assert.equal(repoSelected(mounted, 'repo-a'), true)
  const disabledSelect = repoSelect(mounted, 'repo-b')
  mounted.harness.focus(disabledSelect)
  assert.notEqual(
    focusedElement(),
    disabledSelect,
    'a disabled repository control cannot take focus while a write runs',
  )
  mounted.harness.keydown(disabledSelect, { key: ' ' })
  await mounted.harness.flush()
  assert.equal(
    repoSelected(mounted, 'repo-a'),
    true,
    'keyboard activation is unavailable while busy',
  )
  mounted.harness.contextmenu(repoRow(mounted, 'repo-b'))
  await mounted.harness.flush()
  assert.equal(
    repoMenuButton(mounted, 'repo-b').props['aria-expanded'],
    false,
    'the row context menu stays unavailable while busy',
  )

  const callsBeforeDisclosure = mounted.calls.length
  mounted.harness.focus(busyDisclosure)
  assert.equal(
    focusedElement(),
    busyDisclosure,
    'the disclosure takes focus while the row selection control is disabled',
  )
  assert.equal(documentFocus(), busyDisclosure.domNode)
  mounted.harness.keydown(busyDisclosure, { key: 'ArrowLeft' })
  await mounted.harness.flush()
  assert.deepEqual(
    repositoryRows(mounted).map((repoRowElement) => {
      const [name] = collectElements(repoRowElement, (element) =>
        hasClass(element, 'dshgg-fileName'),
      )
      assert.ok(name)
      return elementText(name)
    }),
    ['alpha'],
    'ArrowLeft on the focused disclosure hides the subtree while busy',
  )
  assert.equal(repoDisclosure(mounted, 'repo-a').props['aria-expanded'], false)
  assert.equal(repoSelected(mounted, 'repo-a'), true)
  assert.equal(
    mounted.calls.length,
    callsBeforeDisclosure,
    'keyboard collapse while busy runs no Git',
  )
  assert.equal(
    focusedElement(),
    repoDisclosure(mounted, 'repo-a'),
    'collapsing from the disclosure keeps focus on it',
  )
  mounted.harness.keydown(repoDisclosure(mounted, 'repo-a'), { key: 'ArrowRight' })
  await mounted.harness.flush()
  assert.equal(repositoryRows(mounted).length, 2, 'ArrowRight restores the subtree while busy')
  assert.equal(repoDisclosure(mounted, 'repo-a').props['aria-expanded'], true)
  assert.equal(repoSelected(mounted, 'repo-a'), true)
  assert.equal(
    mounted.calls.length,
    callsBeforeDisclosure,
    'keyboard expand while busy runs no Git',
  )

  mounted.harness.click(repoDisclosure(mounted, 'repo-a'))
  await mounted.harness.flush()
  assert.equal(repositoryRows(mounted).length, 1, 'clicking the disclosure collapses while busy')
  assert.equal(repoDisclosure(mounted, 'repo-a').props['aria-expanded'], false)
  assert.equal(repoSelected(mounted, 'repo-a'), true)
  assert.equal(
    mounted.calls.length,
    callsBeforeDisclosure,
    'pointer collapse while busy runs no Git',
  )
  mounted.harness.click(repoDisclosure(mounted, 'repo-a'))
  await mounted.harness.flush()
  assert.equal(repositoryRows(mounted).length, 2, 'clicking the disclosure expands while busy')
  assert.equal(repoDisclosure(mounted, 'repo-a').props['aria-expanded'], true)
  assert.equal(repoSelected(mounted, 'repo-a'), true)
  assert.equal(mounted.calls.length, callsBeforeDisclosure, 'pointer expand while busy runs no Git')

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
  assert.equal(repoSelected(mounted, 'repo-a'), true)
  assert.equal(lastCall(mounted, 'status')?.repoId, 'repo-a')
  assert.equal(
    repoDisclosure(mounted, 'repo-a').props.tabIndex,
    -1,
    'finishing the write restores the single roving tab stop model',
  )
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

test('switching repositories clears the old graph while the new history is pending', async () => {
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
    historyGates: [undefined, historyGate.promise],
  })
  assert.match(mounted.harness.text(), /Alpha commit/)

  mounted.harness.click(repoRow(mounted, 'repo-b'))
  await mounted.harness.flush()
  assert.match(mounted.harness.text(), /feature-b/, 'the new status has already arrived')
  assert.doesNotMatch(mounted.harness.text(), /Alpha commit/, 'the old graph is not shown')
  assert.equal(
    mounted.harness.findAll((element) => hasClass(element, 'dshgg-graphRow')).length,
    0,
    'no row from the previous repository remains',
  )
  assert.match(mounted.harness.text(), /graph\.loading/, 'the graph pane shows its loading state')

  historyGate.release()
  await mounted.harness.flush()
  assert.match(mounted.harness.text(), /Beta commit/)
  assert.doesNotMatch(mounted.harness.text(), /Alpha commit/)
  await mounted.harness.dispose()
})

test('switching repositories aborts superseded reads without a failure notice', async () => {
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
  const statusIndex = mounted.calls.findIndex(
    (call) => call.op === 'status' && call.repoId === 'repo-a',
  )
  const historyIndex = mounted.calls.findIndex(
    (call) => call.op === 'history' && call.repoId === 'repo-a',
  )
  assert.ok(statusIndex >= 0 && historyIndex >= 0)
  mounted.harness.click(repoRow(mounted, 'repo-b'))
  await mounted.harness.flush()
  assert.equal(mounted.signals[statusIndex]?.aborted, true)
  assert.equal(mounted.signals[historyIndex]?.aborted, true)
  statusGate.release()
  historyGate.release()
  await mounted.harness.flush()
  assert.match(mounted.harness.text(), /feature-b/)
  assert.match(mounted.harness.text(), /Beta commit/)
  assert.doesNotMatch(mounted.harness.text(), /Alpha commit/)
  assert.equal(
    mounted.components.notifications.filter((notification) => !notification.success).length,
    0,
    'cancelled reads do not produce failure notices',
  )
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
  const generationIndex = mounted.calls.findIndex((call) => call.op === 'generate-commit-message')
  assert.ok(generationIndex >= 0)
  mounted.harness.click(repoRow(mounted, 'repo-b'))
  await mounted.harness.flush()
  assert.equal(
    mounted.signals[generationIndex]?.aborted,
    true,
    'switching repositories cancels the pending generation request',
  )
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
      if (request.op === 'repositories') {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            ok: true,
            value: { sessionDirectory: '/repo', repositories: [], truncated: false },
          }),
        }
      }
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
  await harness.flush()
  assert.match(harness.text(), /diff\.error/)
  assert.equal(requests[0]?.op, 'diff')
  assert.equal(requests[0]?.repoId, 'repo-gone')
  assert.equal(requests[0]?.cwd, undefined)
  assert.equal(requests[1]?.op, 'repositories')
  harness.click(buttonByText(harness, 'retry'))
  await harness.flush()
  assert.match(harness.text(), /TWO/)
  assert.equal(requests.length, 3)
  const diffRequests = requests.filter((request) => request.op === 'diff')
  assert.equal(diffRequests.length, 2)
  assert.equal(diffRequests[1]?.repoId, 'repo-gone')
  assert.equal(diffRequests[1]?.cwd, undefined)
  await harness.dispose()
})

test('a diff tab rediscovers once and retries with the new identity after a plugin restart', async () => {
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
  const requests: Array<Record<string, unknown>> = []
  const diffRequests: Array<Record<string, unknown>> = []
  const harness = createHarness({
    fetch: async (_url: string, init: { body: string }) => {
      const request = JSON.parse(init.body) as Record<string, unknown>
      requests.push(request)
      if (request.op === 'repositories') {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            ok: true,
            value: {
              sessionDirectory: '/repo',
              repositories: [
                {
                  repoId: 'repo-a2',
                  name: 'alpha',
                  root: '/repo',
                  relativePath: '',
                  containsSession: true,
                  kind: 'repository',
                },
              ],
              truncated: false,
            },
          }),
        }
      }
      if (request.op === 'diff') {
        diffRequests.push(request)
        if (request.repoId === 'repo-a') {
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
      }
      return { ok: true, status: 200, json: async () => ({ ok: true, value: { ok: true } }) }
    },
    component: null,
    props: {},
  })
  const components = loadComponents(harness)
  const tab = {
    id: 'tab-restarted',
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
      params: {
        path: 'src/app.js',
        repoId: 'repo-a',
        repositoryKey: '/repo',
        cwd: '/repo',
      },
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
  await harness.flush()
  assert.doesNotMatch(harness.text(), /diff\.error/)
  assert.match(harness.text(), /TWO/, 'the originating repository still has its diff')
  assert.equal(diffRequests.length, 2)
  assert.equal(diffRequests[0]?.repoId, 'repo-a')
  assert.equal(diffRequests[1]?.repoId, 'repo-a2')
  assert.equal(
    requests.some((request) => request.op === 'repositories' && request.repoId === undefined),
    true,
    'the tab rediscovers through Session discovery instead of sending its root',
  )
  assert.equal(
    requests.some((request) => 'cwd' in request || 'repositoryKey' in request),
    false,
    'no repository path is sent on the wire',
  )
  await harness.dispose()
})

test('a diff tab retries once after rediscovery and surfaces the original failure when the retry fails', async () => {
  const requests: Array<Record<string, unknown>> = []
  const harness = createHarness({
    fetch: async (_url: string, init: { body: string }) => {
      const request = JSON.parse(init.body) as Record<string, unknown>
      requests.push(request)
      if (request.op === 'repositories') {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            ok: true,
            value: {
              sessionDirectory: '/repo',
              repositories: [
                {
                  repoId: 'repo-a2',
                  name: 'alpha',
                  root: '/repo',
                  relativePath: '',
                  containsSession: true,
                  kind: 'repository',
                },
              ],
              truncated: false,
            },
          }),
        }
      }
      if (request.op === 'diff') {
        return {
          ok: false,
          status: 404,
          json: async () => ({
            ok: false,
            error:
              request.repoId === 'repo-a'
                ? { code: 'repository-not-found', message: 'gone' }
                : { code: 'git-command-failed', message: 'retry broke' },
          }),
        }
      }
      return { ok: true, status: 200, json: async () => ({ ok: true, value: { ok: true } }) }
    },
    component: null,
    props: {},
  })
  const components = loadComponents(harness)
  const tab = {
    id: 'tab-retry-fails',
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
      params: {
        path: 'src/app.js',
        repoId: 'repo-a',
        repositoryKey: '/repo',
        cwd: '/repo',
      },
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
  await harness.flush()
  assert.match(harness.text(), /diff\.error/)
  const diffRequests = requests.filter((request) => request.op === 'diff')
  assert.equal(diffRequests.length, 2)
  assert.equal(diffRequests[0]?.repoId, 'repo-a')
  assert.equal(diffRequests[1]?.repoId, 'repo-a2')
  assert.equal(requests.filter((request) => request.op === 'repositories').length, 1)
  assert.equal(requests.length, 3, 'the tab stops after one retry')
  assert.ok(
    components.notifications.some(
      (notification) => notification.text === 'error.repositoryNotFound',
    ),
    'the original repository-not-found failure is surfaced after the failed retry',
  )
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
  assert.equal(repoSelected(second, 'repo-a'), true)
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
  assert.equal(repoSelected(mounted, 'repo-a'), true)
  const beforeRepositories = opCount(mounted, 'repositories')
  const beforeStatus = opCount(mounted, 'status')

  mounted.harness.click(repoDisclosure(mounted, 'repo-a'))
  await mounted.harness.flush()
  assert.equal(repositoryRows(mounted).length, 1)
  assert.equal(repoDisclosure(mounted, 'repo-a').props['aria-expanded'], false)
  assert.equal(repoSelected(mounted, 'repo-a'), true)

  await toggleToolbarView(mounted, 'sections.repositories')
  assert.equal(toolbarItem(mounted, 'sections.repositories').props['aria-checked'], false)
  assert.equal(opCount(mounted, 'repositories'), beforeRepositories)
  assert.equal(opCount(mounted, 'status'), beforeStatus)
  assert.equal(repoSelected(mounted, 'repo-a'), true)

  await toggleToolbarView(mounted, 'sections.repositories')
  assert.equal(toolbarItem(mounted, 'sections.repositories').props['aria-checked'], true)
  assert.equal(opCount(mounted, 'repositories'), beforeRepositories)
  assert.equal(opCount(mounted, 'status'), beforeStatus)
  assert.equal(
    repositoryRows(mounted).length,
    1,
    'the collapse state survives hiding and re-showing Repositories',
  )
  assert.equal(repoDisclosure(mounted, 'repo-a').props['aria-expanded'], false)
  assert.equal(repoSelected(mounted, 'repo-a'), true)
  mounted.harness.click(repoDisclosure(mounted, 'repo-a'))
  await mounted.harness.flush()
  assert.equal(repositoryRows(mounted).length, 2)
  mounted.harness.click(repoSelect(mounted, 'repo-b'))
  await mounted.harness.flush()
  assert.equal(repoSelected(mounted, 'repo-b'), true)
  const afterSelectStatus = opCount(mounted, 'status')
  await toggleToolbarView(mounted, 'sections.repositories')
  await toggleToolbarView(mounted, 'sections.repositories')
  assert.equal(repoSelected(mounted, 'repo-b'), true)
  assert.equal(opCount(mounted, 'repositories'), beforeRepositories)
  assert.equal(opCount(mounted, 'status'), afterSelectStatus)
  await mounted.harness.dispose()
})

test('a repository-not-found answer for a removed repository rediscovers once, reports it missing and falls back', async () => {
  const form = viewForm({ repositories: true, workspace: true, graph: true })
  const mounted = await mountGit({
    preferenceForm: form,
    repositories: {
      sessionDirectory: '/repo',
      repositories: [REPO_A, REPO_B],
      truncated: false,
    },
    repositoryPages: pages([REPO_A, REPO_B], [REPO_A]),
    statusPages: [STATUS_A, STATUS_B, STATUS_A],
    failStatusPages: [1],
    failCode: 'repository-not-found',
    failMessage: 'gone',
  })
  mounted.harness.click(repoRow(mounted, 'repo-b'))
  await mounted.harness.flush()
  await mounted.harness.flush()
  assert.equal(repoSelected(mounted, 'repo-a'), true)
  assert.equal(lastCall(mounted, 'status')?.repoId, 'repo-a')
  assert.equal(
    mounted.components.notifications.filter(
      (notification) => notification.text === 'repositories.missing',
    ).length,
    1,
  )
  assert.ok(lastCall(mounted, 'repositories'))
  assert.equal(
    mounted.calls.filter((call) => call.op === 'repositories').length,
    2,
    'the failure triggers one rediscovery',
  )
  assert.equal(
    mounted.calls.filter((call) => call.op === 'status' && call.repoId === 'repo-b').length,
    1,
    'the removed repository is not retried against the fallback identity',
  )
  await mounted.harness.dispose()
})

test('hiding Workspace or Commit graph closes the transient surfaces they own', async () => {
  const form = createConfigForm()
  const mounted = await mountGit({ preferenceForm: form })
  await openDiscard(mounted)
  floatingPanel(mounted.harness)
  const first = form.form.getSnapshot()
  mounted.harness.act(() => {
    form.publish({
      ...first,
      value: {
        ...(first.value as Record<string, unknown>),
        views: { repositories: false, workspace: false, graph: true },
      },
      revision: (first.revision ?? 0) + 1,
    })
  })
  await mounted.harness.flush()
  await finishMotion(mounted.harness)
  assert.equal(mounted.harness.findAll((element) => element.props.role === 'alertdialog').length, 0)

  await openCommitDetails(mounted)
  commitCard(mounted.harness)
  const second = form.form.getSnapshot()
  mounted.harness.act(() => {
    form.publish({
      ...second,
      value: {
        ...(second.value as Record<string, unknown>),
        views: { repositories: false, workspace: false, graph: false },
      },
      revision: (second.revision ?? 0) + 1,
    })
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

test('returning to a repository advances its generation and drops the older answer', async (t) => {
  const gate = deferred()
  t.after(() => gate.release())
  const staleRemotes: RemotesResult = {
    remotes: [
      {
        name: 'stale-origin',
        fetchUrl: 'https://example.test/stale.git',
        pushUrl: 'https://example.test/stale.git',
      },
    ],
  }
  const freshRemotes: RemotesResult = {
    remotes: [
      {
        name: 'fresh-origin',
        fetchUrl: 'https://example.test/fresh.git',
        pushUrl: 'https://example.test/fresh.git',
      },
    ],
  }
  const publishStatus = createStatus({
    repo: createRepo({
      root: '/repo',
      cwd: '/repo',
      branch: 'feature-a',
      upstream: null,
      ahead: 0,
      behind: 0,
    }),
    files: STATUS.files,
  })
  const mounted = await mountGit({
    preferenceForm: viewForm({ repositories: true, workspace: true, graph: true }),
    repositories: {
      sessionDirectory: '/repo',
      repositories: [REPO_A, REPO_B],
      truncated: false,
    },
    statusPages: [publishStatus, STATUS_B, publishStatus],
    historyPages: [HISTORY_A, HISTORY_B, HISTORY_A],
    remotesPages: [staleRemotes, freshRemotes],
    remotesGates: [gate.promise, undefined],
  })
  await openRemoteMenu(mounted)
  assert.equal(remotesCalls(mounted), 1, 'opening the menu reads the first repository remotes')
  mounted.harness.click(repoRow(mounted, 'repo-b'))
  await mounted.harness.flush()
  assert.equal(repoSelected(mounted, 'repo-b'), true)
  mounted.harness.click(repoRow(mounted, 'repo-a'))
  await mounted.harness.flush()
  assert.equal(repoSelected(mounted, 'repo-a'), true)
  const beforeReopen = remotesCalls(mounted)
  await openRemoteMenu(mounted)
  await mounted.harness.flush()
  assert.ok(
    remotesCalls(mounted) > beforeReopen,
    'returning to the same repository identity starts a fresh remotes read',
  )
  gate.release()
  await mounted.harness.flush()
  await mounted.harness.flush()
  mounted.harness.click(remoteMenuItem(mounted, 'remote.publishBranch'))
  await mounted.harness.flush()
  assert.equal(
    lastCall(mounted, 'publish')?.remote,
    'fresh-origin',
    'the late answer from the earlier generation is dropped',
  )
  await mounted.harness.dispose()
})

/** One handler observation recorded by the event-bubbling probe. */
interface BubbleSeen {
  readonly handler: string
  readonly target: string
  readonly currentTarget: string
  readonly prevented: boolean
}

/** Props of the event-bubbling probe rendered through the real harness. */
interface EventBubbleTreeProps {
  readonly log: string[]
  readonly seen: BubbleSeen[]
}

/** A nested tree whose handlers observe real DOM targets and bubbling. */
function EventBubbleTree(props: EventBubbleTreeProps): ReactElement {
  const { log, seen } = props
  return createElement(
    'div',
    {
      id: 'root',
      onClick: (event) => {
        log.push('root-click')
        seen.push({
          handler: 'root-click',
          target: (event.target as HTMLElement).id,
          currentTarget: (event.currentTarget as HTMLElement).id,
          prevented: event.defaultPrevented,
        })
      },
      onKeyDown: (event) => {
        log.push('root-key')
        seen.push({
          handler: 'root-key',
          target: (event.target as HTMLElement).id,
          currentTarget: (event.currentTarget as HTMLElement).id,
          prevented: event.defaultPrevented,
        })
      },
    },
    createElement(
      'section',
      { id: 'section' },
      createElement(
        'button',
        {
          id: 'first',
          type: 'button',
          onFocus: () => log.push('first-focus'),
          onBlur: () => log.push('first-blur'),
          onClick: (event) => {
            log.push('first-click')
            seen.push({
              handler: 'first-click',
              target: (event.target as HTMLElement).id,
              currentTarget: (event.currentTarget as HTMLElement).id,
              prevented: event.defaultPrevented,
            })
            event.stopPropagation()
          },
          onKeyDown: (event) => {
            log.push('first-key')
            event.stopPropagation()
          },
        },
        'first',
      ),
      createElement(
        'button',
        {
          id: 'second',
          type: 'button',
          onClick: (event) => {
            log.push('second-click')
            seen.push({
              handler: 'second-click',
              target: (event.target as HTMLElement).id,
              currentTarget: (event.currentTarget as HTMLElement).id,
              prevented: event.defaultPrevented,
            })
            event.preventDefault()
          },
          onKeyDown: (event) => {
            log.push('second-key')
            seen.push({
              handler: 'second-key',
              target: (event.target as HTMLElement).id,
              currentTarget: (event.currentTarget as HTMLElement).id,
              prevented: event.defaultPrevented,
            })
            event.preventDefault()
          },
        },
        'second',
      ),
    ),
  )
}

test('the real DOM harness models focus, bubbling, currentTarget and default prevention', async () => {
  const log: string[] = []
  const seen: Array<{
    handler: string
    target: string
    currentTarget: string
    prevented: boolean
  }> = []
  const harness = createHarness({
    fetch: async () => {
      throw new Error('the host contract test never calls fetch')
    },
    component: null,
    props: {},
  })
  harness.setComponent(EventBubbleTree as unknown as TestComponent, { log, seen })
  try {
    await harness.render()
    const doc = globalThis.document
    const documentSeen: Array<{ key: string; currentTarget: unknown; prevented: boolean }> = []
    const documentListener = (event: KeyboardEvent): void => {
      documentSeen.push({
        key: event.key,
        currentTarget: event.currentTarget,
        prevented: event.defaultPrevented,
      })
    }
    doc.addEventListener('keydown', documentListener)
    try {
      const [a, b] = harness.findAll((element) => element.type === 'button')
      const rootElement = harness.findAll((element) => element.type === 'div')[0]
      assert.ok(a)
      assert.ok(b)
      assert.ok(rootElement)
      assert.equal(a.parentElement?.type, 'section', 'parentElement links to the rendered parent')
      assert.equal(a.isConnected, true, 'committed elements report themselves connected')
      assert.equal(a.domNode?.parentElement, rootElement.domNode?.querySelector('section'))

      a.focus?.()
      assert.equal(focusedElement(), a, 'focus sets document.activeElement')
      assert.equal(documentFocus(), a.domNode)
      assert.deepEqual(log, ['first-focus'])
      a.blur?.()
      assert.equal(focusedElement(), null, 'blur returns focus to the document body')
      assert.equal(documentFocus(), doc.body)
      assert.deepEqual(log, ['first-focus', 'first-blur'])
      harness.focus(a)
      assert.equal(focusedElement(), a)

      harness.click(a)
      assert.equal(log.at(-1), 'first-click')
      assert.deepEqual(seen.at(-1), {
        handler: 'first-click',
        target: 'first',
        currentTarget: 'first',
        prevented: false,
      })
      assert.equal(
        seen.some((entry) => entry.handler === 'root-click'),
        false,
        'stopPropagation keeps the click from its ancestors',
      )

      harness.click(b)
      assert.deepEqual(log.slice(-2), ['second-click', 'root-click'])
      const secondClick = seen.find((entry) => entry.handler === 'second-click')
      const rootClick = seen.find((entry) => entry.handler === 'root-click')
      assert.equal(secondClick?.target, 'second')
      assert.equal(secondClick?.currentTarget, 'second')
      assert.equal(secondClick?.prevented, false)
      assert.equal(rootClick?.target, 'second')
      assert.equal(rootClick?.currentTarget, 'root')
      assert.equal(rootClick?.prevented, true, 'preventDefault is visible to later handlers')

      harness.keydown(b, { key: 'Escape' })
      assert.deepEqual(log.slice(-2), ['second-key', 'root-key'])
      const rootKey = seen.find((entry) => entry.handler === 'root-key')
      assert.equal(rootKey?.target, 'second')
      assert.equal(rootKey?.currentTarget, 'root')
      assert.equal(rootKey?.prevented, true)
      assert.deepEqual(documentSeen, [{ key: 'Escape', currentTarget: doc, prevented: true }])

      const rootKeyCount = seen.filter((entry) => entry.handler === 'root-key').length
      harness.keydown(a, { key: 'Escape' })
      assert.equal(log.at(-1), 'first-key')
      assert.equal(
        seen.filter((entry) => entry.handler === 'root-key').length,
        rootKeyCount,
        'stopPropagation keeps the key from its ancestors',
      )
      assert.equal(documentSeen.length, 1, 'stopPropagation keeps the key from document listeners')
    } finally {
      doc.removeEventListener('keydown', documentListener)
    }
  } finally {
    await harness.dispose()
  }
})
