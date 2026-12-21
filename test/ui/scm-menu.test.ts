/**
 * The Source Control toolbar menu, mounted through the built bundle.
 *
 * These tests exercise the real panel wiring: opening the toolbar menu loads
 * the five lists, a disclosure expands in place, a command runs through the
 * shared busy/refresh wrapper, and the prompt layer renders the forms the menu
 * opens. They assert Host request payloads and the profile writes the view and
 * order choices produce rather than component internals; see
 * `support/ui-panel.ts` for the fixture.
 */

import assert from 'node:assert/strict'
import { afterEach, test } from 'node:test'
import { createBranches, createRepo, createStatus, REPO } from '../support/fixtures.ts'
import type { MountedGit } from '../support/ui-panel.ts'
import {
  buttonByText,
  buttonContaining,
  commitBox,
  dialogInput,
  dispatchDocumentPointerdown,
  disposeUiLifetimes,
  elementText,
  escapeKeydown,
  finishMotion,
  floatingPanel,
  hasClass,
  isElement,
  loadUiPanel,
  mountGit,
  opCount,
  openWorkspaceMenu,
  workspaceButton,
} from '../support/ui-panel.ts'

afterEach(disposeUiLifetimes)

await loadUiPanel()

/** Expand one in-place menu group. */
async function openGroup(mounted: MountedGit, label: string): Promise<void> {
  // Closing the menu unmounts its rows, so a reopened group starts collapsed;
  // checking the committed state keeps this helper idempotent.
  const disclosure = buttonContaining(mounted.harness, label)
  if (disclosure.props['aria-expanded'] === true) return
  mounted.harness.click(disclosure)
  await mounted.harness.flush()
}

/** Find one menu row by its visible label, failing when it is absent. */
function menuItem(mounted: MountedGit, label: string) {
  const item = mounted.harness
    .findAll((element) => hasClass(element, 'dshgg-menuItem'))
    .find((element) => elementText(element) === label)
  assert.ok(item, `no menu row labelled "${label}"`)
  return item
}

test('opening the Workspace menu loads the five Source Control lists in parallel', async () => {
  const mounted = await mountGit()
  await openWorkspaceMenu(mounted)
  const [scmMenu] = mounted.harness.findAll((element) => hasClass(element, 'dshgg-menu'))
  assert.ok(scmMenu, 'the toolbar menu draws its popup')
  assert.ok(
    hasClass(scmMenu, 'dshgg-panelMenu') && hasClass(scmMenu, 'dshgg-scmMenu'),
    'the toolbar menu keeps its wider shared panel popup surface',
  )
  for (const operation of ['branches', 'tags', 'stashes', 'remotes']) {
    assert.ok(opCount(mounted, operation) >= 1, `opening the menu reads ${operation}`)
  }
  // The menu stays usable while the reads land: the submenu disclosures are
  // present even though the test Host answers some lists with `{ ok: true }`.
  for (const label of [
    'scm.viewSort',
    'scm.checkoutTo',
    'scm.commit',
    'scm.changes',
    'scm.pullPush',
    'scm.branch',
    'scm.remotes',
    'scm.stash',
    'scm.tags',
  ]) {
    assert.ok(menuItem(mounted, label), `${label} is offered`)
  }
  assert.equal(
    mounted.harness.findAll(
      (element) =>
        hasClass(element, 'dshgg-menuItem') && elementText(element) === 'menu.showOutput',
    ).length,
    0,
    'Show Output stays in the toolbar menu only',
  )
  await mounted.harness.dispose()
})

test('the View & Sort rows store the view and order in the profile and close the menu', async () => {
  const mounted = await mountGit()
  await openWorkspaceMenu(mounted)
  const topLevelViews = mounted.harness
    .findAll((element) => hasClass(element, 'dshgg-menuItem'))
    .filter((element) => ['scm.viewAsTree', 'scm.viewAsList'].includes(elementText(element)))
  assert.equal(topLevelViews.length, 0, 'the menu has no separate top-level view toggle')
  await openGroup(mounted, 'scm.viewSort')
  mounted.harness.click(menuItem(mounted, 'scm.viewAsTree'))
  await mounted.harness.flush()
  assert.deepEqual(mounted.form.writes.at(-1)?.ops, [
    { op: 'set', path: ['changes', 'view'], value: 'tree' },
  ])
  assert.equal(workspaceButton(mounted, 'menu.more').props['aria-expanded'], false)

  await openWorkspaceMenu(mounted)
  await openGroup(mounted, 'scm.viewSort')
  const treeRows = mounted.harness
    .findAll((element) => hasClass(element, 'dshgg-menuItem'))
    .filter((element) => elementText(element) === 'scm.viewAsTree')
  assert.ok(
    treeRows.some((row) => row.props['aria-checked'] === true),
    'the active view is checked',
  )
  mounted.harness.click(menuItem(mounted, 'scm.sortName'))
  await mounted.harness.flush()
  assert.deepEqual(mounted.form.writes.at(-1)?.ops, [
    { op: 'set', path: ['changes', 'sort'], value: 'name' },
  ])
  assert.equal(workspaceButton(mounted, 'menu.more').props['aria-expanded'], false)
  await mounted.harness.dispose()
})

test('View & Sort divides the view choices from the order choices', async () => {
  const mounted = await mountGit()
  await openWorkspaceMenu(mounted)
  await openGroup(mounted, 'scm.viewSort')
  const [group] = mounted.harness.findAll(
    (element) =>
      hasClass(element, 'dshgg-menuGroup') && element.props['aria-label'] === 'scm.viewSort',
  )
  assert.ok(group, 'the View & Sort group expands')
  const rows = group.children.filter(isElement)
  assert.deepEqual(
    rows.map((row) => (row.props.role === 'separator' ? 'separator' : elementText(row))),
    [
      'scm.viewAsTree',
      'scm.viewAsList',
      'separator',
      'scm.sortName',
      'scm.sortPath',
      'scm.sortStatus',
    ],
  )
  await mounted.harness.dispose()
})

test('a local branch checkout runs through the shared wrapper and closes the menu', async () => {
  const mounted = await mountGit()
  await openWorkspaceMenu(mounted)
  await openGroup(mounted, 'scm.checkoutTo')
  mounted.harness.click(menuItem(mounted, 'feature/sidebar'))
  await mounted.harness.flush()
  const checkout = mounted.calls.find((call) => call.op === 'checkout')
  assert.equal(checkout?.branch, 'feature/sidebar')
  assert.equal(workspaceButton(mounted, 'menu.more').props['aria-expanded'], false)
  assert.deepEqual(mounted.components.notifications.at(-1), {
    text: 'scm.checkoutDone',
    success: true,
  })
  await mounted.harness.dispose()
})

test('Checkout to lists local branches, remote branches and tags directly under headings', async () => {
  const mounted = await mountGit({
    branches: createBranches(['main', 'feature/sidebar'], 'main', [
      { name: 'origin/main', remote: 'origin', branch: 'main' },
    ]),
  })
  await openWorkspaceMenu(mounted)
  await openGroup(mounted, 'scm.checkoutTo')
  const [group] = mounted.harness.findAll(
    (element) =>
      hasClass(element, 'dshgg-menuGroup') && element.props['aria-label'] === 'scm.checkoutTo',
  )
  assert.ok(group, 'Checkout to expands its group')
  for (const nested of ['scm.localBranches', 'scm.remoteBranches', 'scm.tagsHeading']) {
    assert.equal(
      mounted.harness.findAll(
        (element) =>
          element.type === 'button' &&
          hasClass(element, 'dshgg-menuDisclosure') &&
          elementText(element) === nested,
      ).length,
      0,
      `${nested} is a heading, not a nested disclosure`,
    )
  }
  assert.deepEqual(
    group.children
      .filter(isElement)
      .filter((child) => hasClass(child, 'dshgg-menuNote'))
      .map((child) => elementText(child)),
    ['scm.localBranches', 'scm.remoteBranches', 'scm.tagsHeading'],
  )
  assert.equal(menuItem(mounted, 'main').props['aria-checked'], true)
  assert.equal(menuItem(mounted, 'main').props.disabled, true)
  assert.equal(menuItem(mounted, 'feature/sidebar').props.disabled, false)
  assert.equal(menuItem(mounted, 'origin/main').props.disabled, false)
  assert.equal(menuItem(mounted, 'v1.0').props.disabled, false)
  assert.ok(menuItem(mounted, 'scm.checkoutCommit'))
  await mounted.harness.dispose()
})

test('Create Branch from offers local branches, remote branches and tags', async () => {
  const mounted = await mountGit({
    branches: createBranches(['main', 'feature/sidebar'], 'main', [
      { name: 'origin/main', remote: 'origin', branch: 'main' },
    ]),
  })
  await openWorkspaceMenu(mounted)
  await openGroup(mounted, 'scm.branch')
  await openGroup(mounted, 'scm.createBranchFrom')
  assert.ok(menuItem(mounted, 'main'), 'a local branch is offered')
  assert.ok(menuItem(mounted, 'origin/main'), 'a remote branch is offered')
  assert.ok(menuItem(mounted, 'v1.0'), 'a tag is offered')
  mounted.harness.click(menuItem(mounted, 'v1.0'))
  await mounted.harness.flush()
  const { dialog } = floatingPanel(mounted.harness)
  assert.equal(dialog.props['aria-label'], 'scm.createBranchFromTitle')
  assert.equal(dialogInput(mounted, 'menu.referenceName')?.props.value, '')
  await mounted.harness.dispose()
})

test('Create Branch opens the shared reference form at HEAD', async () => {
  const mounted = await mountGit()
  await openWorkspaceMenu(mounted)
  await openGroup(mounted, 'scm.branch')
  mounted.harness.click(menuItem(mounted, 'branch.create'))
  await mounted.harness.flush()
  const { dialog } = floatingPanel(mounted.harness)
  assert.equal(dialog.props['aria-label'], 'menu.createBranch')
  assert.equal(opCount(mounted, 'create-branch'), 0, 'the form runs no Git before submit')
  await mounted.harness.dispose()
})

test('an empty commit message disables the commit rows and clicking one runs no Git', async () => {
  const mounted = await mountGit()
  await openWorkspaceMenu(mounted)
  await openGroup(mounted, 'scm.commit')
  const row = menuItem(mounted, 'commit.action')
  assert.equal(row.props.disabled, true, 'a blank message disables every commit variant')
  mounted.harness.click(row)
  await mounted.harness.flush()
  assert.equal(opCount(mounted, 'commit'), 0, 'a disabled commit row never reaches the Host')
  assert.ok(
    mounted.harness.findAll((element) => hasClass(element, 'dshgg-menuItem')).length > 0,
    'the menu stays open because no action started',
  )
  await mounted.harness.dispose()
})

test('Abort Rebase runs only while a rebase is in progress', async () => {
  const mounted = await mountGit({
    status: createStatus({ repo: { ...REPO, state: 'rebase' }, files: [] }),
  })
  await openWorkspaceMenu(mounted)
  await openGroup(mounted, 'scm.commit')
  const row = menuItem(mounted, 'commit.abortRebase')
  assert.equal(row.props.disabled, false, 'a rebase can be aborted')
  mounted.harness.click(row)
  await mounted.harness.flush()
  assert.equal(opCount(mounted, 'rebase-abort'), 1)
  await mounted.harness.dispose()
})

test('the idle panel disables Abort Rebase', async () => {
  const mounted = await mountGit({ status: createStatus({ repo: REPO, files: [] }) })
  await openWorkspaceMenu(mounted)
  await openGroup(mounted, 'scm.commit')
  assert.equal(menuItem(mounted, 'commit.abortRebase').props.disabled, true)
  await mounted.harness.dispose()
})

test('Clone stays available outside a repository and suggests the folder from the URL', async () => {
  const mounted = await mountGit({
    repositories: { sessionDirectory: '/tmp/plain', repositories: [], truncated: false },
  })
  const clone = buttonByText(mounted.harness, 'scm.clone')
  assert.notEqual(clone.props.disabled, true, 'Clone works before repository discovery')
  mounted.harness.click(clone)
  await mounted.harness.flush()
  floatingPanel(mounted.harness)

  const url = dialogInput(mounted, 'scm.cloneUrl')
  const path = dialogInput(mounted, 'scm.clonePath')
  assert.ok(url && path, 'the clone form shows both fields')
  mounted.harness.change(url, 'https://example.test/owner/repo.git')
  await mounted.harness.flush()
  assert.equal(dialogInput(mounted, 'scm.clonePath')?.props.value, 'repo')

  const edited = dialogInput(mounted, 'scm.clonePath')
  assert.ok(edited)
  mounted.harness.change(edited, 'checkout')
  await mounted.harness.flush()
  const urlAgain = dialogInput(mounted, 'scm.cloneUrl')
  assert.ok(urlAgain)
  mounted.harness.change(urlAgain, 'https://example.test/owner/other.git')
  await mounted.harness.flush()
  assert.equal(
    dialogInput(mounted, 'scm.clonePath')?.props.value,
    'checkout',
    'an edited folder stops following the URL',
  )

  mounted.harness.click(buttonContaining(mounted.harness, 'scm.cloneAction'))
  await mounted.harness.flush()
  const cloneCall = mounted.calls.find((call) => call.op === 'clone')
  assert.equal(cloneCall?.url, 'https://example.test/owner/other.git')
  assert.equal(cloneCall?.path, 'checkout')
  await finishMotion(mounted.harness)
  await mounted.harness.dispose()
})

test('the Commit group follows the draft, changes and amend rules', async () => {
  const mounted = await mountGit()
  const box = commitBox(mounted.harness)
  assert.ok(box, 'the commit box is rendered')
  mounted.harness.change(box, 'Write tests')
  await mounted.harness.flush()
  await openWorkspaceMenu(mounted)
  await openGroup(mounted, 'scm.commit')
  assert.equal(menuItem(mounted, 'commit.action').props.disabled, false)
  assert.equal(menuItem(mounted, 'commit.staged').props.disabled, false)
  assert.equal(menuItem(mounted, 'commit.all').props.disabled, false)
  assert.equal(
    menuItem(mounted, 'commit.abortRebase').props.disabled,
    true,
    'a valid draft does not make a rebase abort available',
  )
  mounted.harness.click(menuItem(mounted, 'commit.action'))
  await mounted.harness.flush()
  const commit = mounted.calls.find((call) => call.op === 'commit')
  assert.equal(commit?.message, 'Write tests')
  assert.equal(workspaceButton(mounted, 'menu.more').props['aria-expanded'], false)
  await mounted.harness.dispose()
})

test('Commit All stages every change and the signed-off variant signs off', async () => {
  const mounted = await mountGit()
  const box = commitBox(mounted.harness)
  assert.ok(box)
  mounted.harness.change(box, 'Stage everything')
  await mounted.harness.flush()
  await openWorkspaceMenu(mounted)
  await openGroup(mounted, 'scm.commit')
  mounted.harness.click(menuItem(mounted, 'commit.all'))
  await mounted.harness.flush()
  const all = mounted.calls.find((call) => call.op === 'commit')
  assert.equal(all?.message, 'Stage everything')
  assert.equal(all?.stageAll, true, 'Commit All stages every change')
  assert.equal(all?.signoff, undefined)

  const nextBox = commitBox(mounted.harness)
  assert.ok(nextBox)
  mounted.harness.change(nextBox, 'Sign this')
  await mounted.harness.flush()
  await openWorkspaceMenu(mounted)
  await openGroup(mounted, 'scm.commit')
  mounted.harness.click(menuItem(mounted, 'commit.signoff'))
  await mounted.harness.flush()
  const signed = mounted.calls
    .filter((call) => call.op === 'commit')
    .find((call) => call.message === 'Sign this')
  assert.equal(signed?.signoff, true, 'the signed-off variant sends signoff')
  await mounted.harness.dispose()
})

test('Pull from stays available without an upstream while Sync needs one', async () => {
  const mounted = await mountGit({
    status: createStatus({ repo: createRepo({ upstream: null }), files: [] }),
    branches: createBranches(['main', 'feature/sidebar'], 'main', [
      { name: 'origin/main', remote: 'origin', branch: 'main' },
    ]),
  })
  await openWorkspaceMenu(mounted)
  await openGroup(mounted, 'scm.pullPush')
  assert.equal(menuItem(mounted, 'remote.sync').props.disabled, true)
  assert.equal(menuItem(mounted, 'scm.pull').props.disabled, true)
  await openGroup(mounted, 'scm.pullFrom')
  const remote = menuItem(mounted, 'origin/main')
  assert.equal(remote.props.disabled, false, 'an explicit remote branch needs no upstream')
  mounted.harness.click(remote)
  await mounted.harness.flush()
  const pull = mounted.calls.find((call) => call.op === 'pull-from')
  assert.equal(pull?.remote, 'origin')
  assert.equal(pull?.branch, 'main')
  await mounted.harness.dispose()
})

test('the Fetch rows run their own operations', async () => {
  const mounted = await mountGit()
  await openWorkspaceMenu(mounted)
  mounted.harness.click(menuItem(mounted, 'scm.fetch'))
  await mounted.harness.flush()
  assert.equal(opCount(mounted, 'fetch'), 1)

  await openWorkspaceMenu(mounted)
  await openGroup(mounted, 'scm.pullPush')
  mounted.harness.click(menuItem(mounted, 'scm.fetchPrune'))
  await mounted.harness.flush()
  assert.equal(opCount(mounted, 'fetch-prune'), 1)

  await openWorkspaceMenu(mounted)
  await openGroup(mounted, 'scm.pullPush')
  mounted.harness.click(menuItem(mounted, 'scm.fetchAll'))
  await mounted.harness.flush()
  assert.equal(opCount(mounted, 'fetch-all'), 1)
  await mounted.harness.dispose()
})

test('Checkout to a tag checks the ref out with a detached HEAD', async () => {
  const mounted = await mountGit()
  await openWorkspaceMenu(mounted)
  await openGroup(mounted, 'scm.checkoutTo')
  mounted.harness.click(menuItem(mounted, 'v1.0'))
  await mounted.harness.flush()
  const checkout = mounted.calls.find((call) => call.op === 'checkout-ref')
  assert.equal(checkout?.ref, 'v1.0')
  assert.deepEqual(mounted.components.notifications.at(-1), {
    text: 'scm.checkoutDetachedDone',
    success: true,
  })
  await mounted.harness.dispose()
})

test('Checkout Commit opens a form and checks out the typed ref', async () => {
  const mounted = await mountGit()
  await openWorkspaceMenu(mounted)
  await openGroup(mounted, 'scm.checkoutTo')
  mounted.harness.click(menuItem(mounted, 'scm.checkoutCommit'))
  await mounted.harness.flush()
  const input = dialogInput(mounted, 'scm.checkoutCommitField')
  assert.ok(input, 'the form asks for a ref')
  mounted.harness.change(input, 'HEAD~2')
  await mounted.harness.flush()
  mounted.harness.click(buttonContaining(mounted.harness, 'scm.checkoutCommitAction'))
  await mounted.harness.flush()
  const checkout = mounted.calls.find((call) => call.op === 'checkout-ref')
  assert.equal(checkout?.ref, 'HEAD~2')
  await mounted.harness.dispose()
})

test('the latest stash rows act on the newest stash only when one exists', async () => {
  const mounted = await mountGit()
  await openWorkspaceMenu(mounted)
  await openGroup(mounted, 'scm.stash')
  mounted.harness.click(menuItem(mounted, 'stash.applyLatest'))
  await mounted.harness.flush()
  assert.equal(opCount(mounted, 'stash-apply'), 1)

  await openWorkspaceMenu(mounted)
  await openGroup(mounted, 'scm.stash')
  await openGroup(mounted, 'stash.apply')
  mounted.harness.click(menuItem(mounted, 'WIP on main: work in progress'))
  await mounted.harness.flush()
  const apply = mounted.calls.filter((call) => call.op === 'stash-apply').at(-1)
  assert.equal(apply?.ref, 'stash@{0}')
  await mounted.harness.dispose()
})

test('opening one Stash picker collapses the other open picker so the same list shows once', async () => {
  const mounted = await mountGit()
  await openWorkspaceMenu(mounted)
  await openGroup(mounted, 'scm.stash')
  await openGroup(mounted, 'stash.apply')
  const stashItem = () =>
    mounted.harness.findAll(
      (element) =>
        hasClass(element, 'dshgg-menuItem') &&
        elementText(element) === 'WIP on main: work in progress',
    )
  assert.equal(stashItem().length, 1)
  await openGroup(mounted, 'stash.pop')
  assert.equal(
    buttonContaining(mounted.harness, 'stash.apply').props['aria-expanded'],
    false,
    'opening Pop Stash... collapses Apply Stash...',
  )
  assert.equal(buttonContaining(mounted.harness, 'stash.pop').props['aria-expanded'], true)
  assert.equal(stashItem().length, 1, 'the same stash list is shown once at a time')
  mounted.harness.click(stashItem()[0])
  await mounted.harness.flush()
  assert.equal(opCount(mounted, 'stash-pop'), 1)
  await mounted.harness.dispose()
})

test('Delete Tag asks for confirmation before deleting the chosen tag', async () => {
  const mounted = await mountGit()
  await openWorkspaceMenu(mounted)
  await openGroup(mounted, 'scm.tags')
  await openGroup(mounted, 'scm.deleteTag')
  mounted.harness.click(menuItem(mounted, 'v1.0'))
  await mounted.harness.flush()
  const { dialog } = floatingPanel(mounted.harness)
  assert.equal(dialog.props['aria-label'], 'scm.deleteTagTitle')
  assert.equal(opCount(mounted, 'delete-tag'), 0, 'the confirmation runs no Git yet')
  mounted.harness.click(buttonContaining(mounted.harness, 'scm.deleteTagAction'))
  await mounted.harness.flush()
  const deletion = mounted.calls.find((call) => call.op === 'delete-tag')
  assert.equal(deletion?.tag, 'v1.0')
  await mounted.harness.dispose()
})

test('Delete Remote Tag opens a form for the chosen remote and submits its tag', async () => {
  const mounted = await mountGit()
  await openWorkspaceMenu(mounted)
  await openGroup(mounted, 'scm.tags')
  await openGroup(mounted, 'scm.deleteRemoteTag')
  mounted.harness.click(menuItem(mounted, 'origin'))
  await mounted.harness.flush()
  const { dialog } = floatingPanel(mounted.harness)
  assert.equal(dialog.props['aria-label'], 'scm.deleteRemoteTagTitle')
  const input = dialogInput(mounted, 'scm.deleteRemoteTagField')
  assert.ok(input, 'the form asks for the tag')
  mounted.harness.change(input, 'v1.0')
  await mounted.harness.flush()
  mounted.harness.click(buttonContaining(mounted.harness, 'scm.deleteRemoteTagAction'))
  await mounted.harness.flush()
  const deletion = mounted.calls.find((call) => call.op === 'delete-remote-tag')
  assert.equal(deletion?.remote, 'origin')
  assert.equal(deletion?.tag, 'v1.0')
  await mounted.harness.dispose()
})

test('Escape and an outside press both dismiss the Source Control menu', async () => {
  const mounted = await mountGit()
  await openWorkspaceMenu(mounted)
  assert.equal(workspaceButton(mounted, 'menu.more').props['aria-expanded'], true)
  const closed = escapeKeydown()
  await mounted.harness.flush()
  assert.equal(closed.prevented, false, 'the menu does not consume Escape')
  assert.equal(workspaceButton(mounted, 'menu.more').props['aria-expanded'], false)

  await openWorkspaceMenu(mounted)
  await openGroup(mounted, 'scm.commit')
  dispatchDocumentPointerdown({})
  await mounted.harness.flush()
  assert.equal(workspaceButton(mounted, 'menu.more').props['aria-expanded'], false)
  assert.equal(
    mounted.harness.findAll((element) => hasClass(element, 'dshgg-menuItem')).length,
    0,
    'an outside press removes the popup',
  )
  await mounted.harness.dispose()
})

test('a list the Host leaves empty renders its empty note instead of failing', async () => {
  const mounted = await mountGit({ tags: { tags: [] }, stashes: { stashes: [] } })
  await openWorkspaceMenu(mounted)
  await openGroup(mounted, 'scm.tags')
  await openGroup(mounted, 'scm.deleteTag')
  const notes = mounted.harness.findAll((element) => hasClass(element, 'dshgg-menuNote'))
  assert.ok(
    notes.some((note) => elementText(note) === 'scm.noTags'),
    'an absent tags array reads as an empty list',
  )
  await openGroup(mounted, 'scm.stash')
  assert.equal(menuItem(mounted, 'stash.dropAll').props.disabled, true)
  await mounted.harness.dispose()
})
