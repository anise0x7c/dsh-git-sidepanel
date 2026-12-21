/**
 * Keyboard behavior of the panel's own dropdown menus, mounted through the
 * built bundle over the real ReactDOM/DOM harness.
 *
 * The model opens on the first available row, skips unavailable rows, moves
 * with arrows/Home/End, jumps by type-ahead, expands and collapses in-place
 * groups, and returns focus to its trigger on Escape without consuming the key.
 */

import assert from 'node:assert/strict'
import { afterEach, test } from 'node:test'
import { en } from '../../src/client/locale/en.ts'
import { createConfigForm } from '../support/fake-ctx.ts'
import { createRepo, createStatus, STATUS } from '../support/fixtures.ts'
import type { TestElement } from '../support/types.ts'
import type { MountedGit } from '../support/ui-panel.ts'
import {
  buttonByLabel,
  buttonInside,
  commitBox,
  commitMenuItems,
  disposeUiLifetimes,
  elementText,
  focusedElement,
  graphHeaderButton,
  hasClass,
  loadUiPanel,
  mountGit,
  repositoryRows,
  toolbarButton,
  workspaceButton,
} from '../support/ui-panel.ts'

afterEach(disposeUiLifetimes)

await loadUiPanel()

/** English copy for the types the built bundle renders. */
function english(key: string, params?: Readonly<Record<string, number | string>>): string {
  let text = (en as Record<string, string>)[key] ?? key
  for (const [name, value] of Object.entries(params ?? {})) {
    text = text.replaceAll(`{${name}}`, String(value))
  }
  return text
}

/** Preference form with the Repositories partition turned on. */
function viewForm(): ReturnType<typeof createConfigForm> {
  const form = createConfigForm()
  const snapshot = form.form.getSnapshot()
  form.publish({
    ...snapshot,
    value: {
      ...(snapshot.value as Record<string, unknown>),
      views: { repositories: true, workspace: true, graph: true },
    },
    user: {
      ...(snapshot.user as Record<string, unknown>),
      views: { repositories: true, workspace: true, graph: true },
    },
    revision: (snapshot.revision ?? 0) + 1,
  })
  return form
}

/** The focused menu row, asserting focus is not on the document body. */
function activeRow(): TestElement {
  const active = focusedElement()
  assert.ok(active, 'a menu row holds focus')
  return active
}

/** Dispatch one keydown to the focused element. */
function pressKey(mounted: MountedGit, key: string): void {
  mounted.harness.keydown(activeRow(), { key })
}

/** Find one button inside the open menu by its visible text. */
function buttonWithText(mounted: MountedGit, text: string, className?: string): TestElement {
  const [button] = mounted.harness.findAll(
    (element) =>
      element.type === 'button' &&
      elementText(element) === text &&
      (className === undefined || hasClass(element, className)),
  )
  assert.ok(button, `no menu button labelled "${text}"`)
  return button
}

/** Find the disclosure row of one in-place group. */
function disclosure(mounted: MountedGit, label: string): TestElement {
  return buttonWithText(mounted, label, 'dshgg-menuDisclosure')
}

/** Mount the panel with English labels and no upstream so Pull/Push are unavailable. */
function mountWithoutUpstream(): Promise<MountedGit> {
  return mountGit({
    t: english,
    status: createStatus({ repo: createRepo({ upstream: null }), files: STATUS.files }),
  })
}

test('the Source Control menu opens on its first available row and moves with arrows, Home/End and type-ahead', async () => {
  const mounted = await mountWithoutUpstream()
  mounted.harness.click(workspaceButton(mounted, 'More actions...'))
  await mounted.harness.flush()
  assert.equal(
    elementText(activeRow()),
    'View & Sort',
    'opening focuses the first available menuitem',
  )
  pressKey(mounted, 'ArrowDown')
  assert.equal(elementText(activeRow()), 'Clone...', 'disabled Pull and Push are skipped')
  pressKey(mounted, 'ArrowDown')
  assert.equal(elementText(activeRow()), 'Checkout to...')
  pressKey(mounted, 'ArrowUp')
  assert.equal(elementText(activeRow()), 'Clone...')
  pressKey(mounted, 'ArrowUp')
  assert.equal(elementText(activeRow()), 'View & Sort')
  pressKey(mounted, 'ArrowUp')
  assert.equal(elementText(activeRow()), 'Tags', 'ArrowUp wraps to the last available row')
  pressKey(mounted, 'ArrowDown')
  assert.equal(
    elementText(activeRow()),
    'View & Sort',
    'ArrowDown wraps to the first available row',
  )
  pressKey(mounted, 'End')
  assert.equal(elementText(activeRow()), 'Tags')
  pressKey(mounted, 'Home')
  assert.equal(elementText(activeRow()), 'View & Sort')
  pressKey(mounted, 'p')
  assert.equal(
    elementText(activeRow()),
    'Pull, Push',
    'type-ahead skips disabled Pull and Push and matches the next label',
  )
  pressKey(mounted, 'Home')
  pressKey(mounted, 'C')
  pressKey(mounted, 'h')
  assert.equal(
    elementText(activeRow()),
    'Checkout to...',
    'type-ahead matches a label prefix case-insensitively',
  )
  pressKey(mounted, 'Home')
  pressKey(mounted, 'R')
  pressKey(mounted, 'E')
  assert.equal(elementText(activeRow()), 'Remotes', 'type-ahead resets after a navigation key')
  await mounted.harness.dispose()
})

test('type-ahead resets after its timeout window', async () => {
  const mounted = await mountWithoutUpstream()
  mounted.harness.click(workspaceButton(mounted, 'More actions...'))
  await mounted.harness.flush()
  const realNow = Date.now
  let now = 10_000
  Date.now = () => now
  try {
    pressKey(mounted, 'r')
    assert.equal(elementText(activeRow()), 'Remotes')
    now += 700
    pressKey(mounted, 'c')
    assert.equal(
      elementText(activeRow()),
      'Clone...',
      'the old type-ahead buffer is cleared after the timeout',
    )
  } finally {
    Date.now = realNow
  }
  await mounted.harness.dispose()
})

test('a disclosure row expands and collapses with the arrow keys and returns focus from its children', async () => {
  const mounted = await mountGit({ t: english })
  mounted.harness.click(workspaceButton(mounted, 'More actions...'))
  await mounted.harness.flush()
  pressKey(mounted, 'ArrowRight')
  await mounted.harness.flush()
  assert.equal(disclosure(mounted, 'View & Sort').props['aria-expanded'], true)
  assert.equal(
    elementText(activeRow()),
    'View & Sort',
    'expanding keeps focus on the disclosure row',
  )
  pressKey(mounted, 'ArrowDown')
  assert.equal(elementText(activeRow()), 'View as Tree', 'ArrowDown enters the expanded group')
  pressKey(mounted, 'ArrowLeft')
  await mounted.harness.flush()
  assert.equal(
    disclosure(mounted, 'View & Sort').props['aria-expanded'],
    false,
    'ArrowLeft from a child collapses its group exactly once',
  )
  assert.equal(elementText(activeRow()), 'View & Sort', 'focus returns to the disclosure')
  assert.equal(
    mounted.harness.findAll(
      (element) => hasClass(element, 'dshgg-menuItem') && elementText(element) === 'View as Tree',
    ).length,
    0,
    'the collapsed group rows leave the DOM',
  )
  await mounted.harness.dispose()
})

test('ArrowLeft collapses a nested group and then its parent group one level at a time', async () => {
  const mounted = await mountGit({ t: english })
  mounted.harness.click(workspaceButton(mounted, 'More actions...'))
  await mounted.harness.flush()
  pressKey(mounted, 'b')
  assert.equal(elementText(activeRow()), 'Branch')
  pressKey(mounted, 'ArrowRight')
  await mounted.harness.flush()
  assert.equal(disclosure(mounted, 'Branch').props['aria-expanded'], true)
  pressKey(mounted, 'ArrowDown')
  assert.equal(elementText(activeRow()), 'Merge into Current Branch')
  pressKey(mounted, 'ArrowRight')
  await mounted.harness.flush()
  await mounted.harness.flush()
  assert.equal(disclosure(mounted, 'Merge into Current Branch').props['aria-expanded'], true)
  pressKey(mounted, 'ArrowDown')
  assert.equal(
    elementText(activeRow()),
    'feature/sidebar',
    'merged refs sit in the same navigation order',
  )
  pressKey(mounted, 'ArrowLeft')
  await mounted.harness.flush()
  assert.equal(disclosure(mounted, 'Merge into Current Branch').props['aria-expanded'], false)
  assert.equal(elementText(activeRow()), 'Merge into Current Branch')
  pressKey(mounted, 'ArrowLeft')
  await mounted.harness.flush()
  assert.equal(disclosure(mounted, 'Branch').props['aria-expanded'], false)
  assert.equal(
    elementText(activeRow()),
    'Branch',
    'ArrowLeft on a collapsed child disclosure collapses its parent group',
  )
  await mounted.harness.dispose()
})

test('Escape closes a menu from a focused row without consuming the key and restores its trigger focus', async () => {
  const mounted = await mountGit({ t: english })
  const trigger = workspaceButton(mounted, 'More actions...')
  mounted.harness.click(trigger)
  await mounted.harness.flush()
  assert.equal(elementText(activeRow()), 'View & Sort')
  const doc = globalThis.document
  let hostSaw = 0
  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.key === 'Escape') hostSaw += 1
  }
  doc.addEventListener('keydown', onKeyDown)
  let prevented = false
  let stopped = false
  try {
    mounted.harness.keydown(activeRow(), {
      key: 'Escape',
      preventDefault: () => {
        prevented = true
      },
      stopPropagation: () => {
        stopped = true
      },
    })
    await mounted.harness.flush()
  } finally {
    doc.removeEventListener('keydown', onKeyDown)
  }
  assert.equal(prevented, false, 'the menu does not prevent Escape default')
  assert.equal(stopped, false, 'the menu does not stop Escape propagation')
  assert.equal(hostSaw, 1, 'the host still receives Escape')
  assert.equal(focusedElement(), trigger, 'Escape returns focus to the menu trigger')
  await mounted.harness.dispose()
})

test('the toolbar menu keyboard model focuses the first row and restores the toolbar trigger', async () => {
  const mounted = await mountGit({ t: english })
  const trigger = toolbarButton(mounted, 'More actions...')
  mounted.harness.click(trigger)
  await mounted.harness.flush()
  assert.equal(elementText(activeRow()), 'Repositories')
  pressKey(mounted, 'ArrowDown')
  assert.equal(elementText(activeRow()), 'Workspace')
  pressKey(mounted, 'End')
  assert.equal(elementText(activeRow()), 'Show Output')
  pressKey(mounted, 'Home')
  assert.equal(elementText(activeRow()), 'Repositories')
  pressKey(mounted, 's')
  assert.equal(elementText(activeRow()), 'Show Output', 'type-ahead matches the last toggle')
  let prevented = false
  mounted.harness.keydown(activeRow(), {
    key: 'Escape',
    preventDefault: () => {
      prevented = true
    },
  })
  await mounted.harness.flush()
  assert.equal(prevented, false)
  assert.equal(focusedElement(), trigger)
  await mounted.harness.dispose()
})

test('the commit action menu focuses its first available row and returns focus to the chevron on Escape', async () => {
  const mounted = await mountWithoutUpstream()
  const box = commitBox(mounted.harness)
  assert.ok(box, 'the commit box renders')
  mounted.harness.change(box, 'feat: keyboard')
  await mounted.harness.flush()
  const trigger = buttonByLabel(mounted.harness, 'Commit actions')
  mounted.harness.click(trigger)
  await mounted.harness.flush()
  assert.equal(
    elementText(activeRow()),
    'Commit',
    'opening focuses the first available commit variant',
  )
  pressKey(mounted, 'ArrowDown')
  assert.equal(elementText(activeRow()), 'Commit (Amend)')
  pressKey(mounted, 'End')
  assert.equal(
    elementText(activeRow()),
    'Commit (Amend)',
    'End lands on the last available row and skips disabled push/sync variants',
  )
  pressKey(mounted, 'ArrowDown')
  assert.equal(elementText(activeRow()), 'Commit', 'ArrowDown wraps over the disabled tail')
  let prevented = false
  mounted.harness.keydown(activeRow(), {
    key: 'Escape',
    preventDefault: () => {
      prevented = true
    },
  })
  await mounted.harness.flush()
  assert.equal(prevented, false)
  assert.equal(commitMenuItems(mounted).length, 0, 'Escape closes the commit menu')
  assert.equal(focusedElement(), trigger, 'focus returns to the split button chevron')
  await mounted.harness.dispose()
})

test('a repository row menu focuses its first available command and restores the row trigger on Escape', async () => {
  const mounted = await mountGit({
    t: english,
    preferenceForm: viewForm(),
    status: createStatus({ repo: createRepo({ upstream: null }), files: STATUS.files }),
  })
  const [row] = repositoryRows(mounted)
  assert.ok(row, 'a repository row renders')
  const trigger = buttonInside(row, 'More actions for repo')
  mounted.harness.click(trigger)
  await mounted.harness.flush()
  assert.equal(
    elementText(activeRow()),
    'Clone...',
    'opening skips the unavailable Pull and Push rows in the repository menu',
  )
  pressKey(mounted, 'ArrowDown')
  assert.equal(elementText(activeRow()), 'Checkout to...')
  pressKey(mounted, 'Escape')
  await mounted.harness.flush()
  assert.equal(focusedElement(), trigger, 'Escape returns focus to the row menu trigger')
  assert.equal(trigger.props['aria-expanded'], false)
  await mounted.harness.dispose()
})

test('a menu with every row unavailable focuses the menu surface itself', async (t) => {
  let release!: () => void
  const until = new Promise<void>((resolve) => {
    release = resolve
  })
  const mounted = await mountGit({
    t: english,
    pending: { op: 'stage', until },
  })
  t.after(async () => {
    release()
    await mounted.harness.flush()
    await mounted.harness.dispose()
  })
  const row = mounted.harness
    .findAll(
      (element) => hasClass(element, 'dshgg-fileRow') && element.props.title === 'src/app.js',
    )
    .at(-1)
  assert.ok(row, 'the changed file row renders')
  mounted.harness.click(buttonInside(row, 'Stage change'))
  await mounted.harness.flush()
  mounted.harness.click(graphHeaderButton(mounted, 'More actions...'))
  await mounted.harness.flush()
  const [menu] = mounted.harness.findAll((element) => element.props.role === 'menu')
  assert.ok(menu, 'the remote menu opens while the operation runs')
  const disabled = mounted.harness.findAll(
    (element) =>
      element.type === 'button' &&
      hasClass(element, 'dshgg-menuItem') &&
      element.props.disabled === true,
  )
  assert.ok(disabled.length > 0, 'the remote menu rows are unavailable while busy')
  assert.equal(
    mounted.harness.findAll(
      (element) =>
        element.type === 'button' &&
        hasClass(element, 'dshgg-menuItem') &&
        element.props.disabled !== true,
    ).length,
    0,
    'every remote menu row is unavailable while busy',
  )
  assert.equal(focusedElement(), menu, 'an all-unavailable menu holds focus on its surface')
  mounted.harness.keydown(menu, { key: 'ArrowDown' })
  assert.equal(focusedElement(), menu, 'navigation leaves focus on the menu surface')
})
