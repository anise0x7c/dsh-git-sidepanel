/**
 * Modal prompt accessibility: aria-modal, background inert, focus trap,
 * document-level Escape and focus restoration to the real opener.
 */

import assert from 'node:assert/strict'
import { afterEach, test } from 'node:test'
import type { RemotesResult } from '../../src/shared/git.ts'
import { createRepo, createStatus } from '../support/fixtures.ts'
import type { TestElement } from '../support/types.ts'
import type { MountedGit } from '../support/ui-panel.ts'
import {
  buttonByText,
  buttonContaining,
  buttonInside,
  collectElements,
  dialogInput,
  disposeUiLifetimes,
  documentKeydown,
  finishMotion,
  floatingPanel,
  focusedElement,
  graphHeaderButton,
  graphMenuTarget,
  hasClass,
  loadUiPanel,
  mountGit,
  openDiscard,
  openRemoteMenu,
  openToolbarGroup,
  openWorkspaceMenu,
  remoteMenuItem,
  runMenuAction,
  workspaceButton,
} from '../support/ui-panel.ts'

afterEach(disposeUiLifetimes)

await loadUiPanel()

/** Every direct background sibling of the prompt layer in the panel root. */
function panelBackground(): HTMLElement[] {
  const root = globalThis.document.querySelector<HTMLElement>('.dshgg-root')
  assert.ok(root, 'the panel root renders')
  return Array.from(root.children).filter((child): child is HTMLElement => {
    if (!(child instanceof HTMLElement)) return false
    return !child.className.split(/\s+/).some((token) => token.startsWith('dshgg-promptMotion'))
  })
}

/** Find one scoped class beneath the panel root. */
function scopedElement(prefix: string): HTMLElement {
  const root = globalThis.document.querySelector<HTMLElement>('.dshgg-root')
  assert.ok(root, 'the panel root renders')
  const found = root.querySelector<HTMLElement>(`[class*="${prefix}_"]`)
  assert.ok(found, `no element with class ${prefix}`)
  return found
}

/** The inline discard button of one changed file row. */
function inlineDiscard(mounted: MountedGit, path = 'src/app.js'): TestElement {
  const row = mounted.harness
    .findAll((element) => hasClass(element, 'dshgg-fileRow') && element.props.title === path)
    .at(-1)
  assert.ok(row, `no changed-file row rendered for ${path}`)
  return buttonInside(row, 'actions.discard')
}

/** Whether the focused element is inside one role menu. */
function focusedInMenu(): boolean {
  const focused = globalThis.document.activeElement
  return focused instanceof Element && focused.closest('[role="menu"]') !== null
}

test('a prompt is a modal alertdialog and makes every background sibling inert until it closes', async (t) => {
  const mounted = await mountGit()
  t.after(() => mounted.harness.dispose())
  const header = scopedElement('dshgg-toolbar')
  const stage = scopedElement('dshgg-stage')
  header.setAttribute('aria-hidden', 'false')
  stage.setAttribute('inert', '')
  await openDiscard(mounted)
  const { dialog } = floatingPanel(mounted.harness)
  assert.equal(dialog.props['aria-modal'], true)
  assert.equal(dialog.props.tabIndex, -1)
  const background = panelBackground()
  assert.ok(background.length >= 2, 'header and stage are background siblings')
  for (const sibling of background) {
    assert.equal(sibling.hasAttribute('inert'), true, 'background siblings become inert')
    assert.equal(
      sibling.getAttribute('aria-hidden'),
      'true',
      'background siblings leave the a11y tree',
    )
  }
  const layer = document.querySelector<HTMLElement>('[class*="dshgg-promptMotion_"]')
  assert.ok(layer)
  assert.equal(layer.hasAttribute('inert'), false, 'the active prompt layer is not inert')
  assert.equal(layer.getAttribute('aria-hidden'), null)

  mounted.harness.click(buttonByText(mounted.harness, 'action.cancel'))
  await mounted.harness.flush()
  const [leaving] = mounted.harness.findAll((element) => hasClass(element, 'dshgg-promptMotion'))
  assert.ok(leaving)
  assert.equal(leaving.props['data-phase'], 'leave', 'the prompt is still leaving')
  assert.equal(header.getAttribute('aria-hidden'), 'false', 'the original aria-hidden returns')
  assert.equal(header.hasAttribute('inert'), false, 'invented inert is removed')
  assert.equal(stage.getAttribute('inert'), '', 'the original inert value returns')
  assert.equal(stage.getAttribute('aria-hidden'), null, 'absent aria-hidden stays absent')
  assert.equal(leaving.props.inert, true, 'the leaving prompt card stays inert')
  assert.equal(leaving.props['aria-hidden'], 'true')
  const tab = documentKeydown('Tab')
  assert.equal(tab.prevented, false, 'a leaving prompt no longer traps Tab')
  const leavingEscape = documentKeydown('Escape')
  assert.equal(leavingEscape.prevented, false, 'a leaving prompt no longer consumes Escape')
  assert.equal(leavingEscape.stopped, false)
  await finishMotion(mounted.harness)
  assert.equal(mounted.harness.findAll((element) => element.props.role === 'alertdialog').length, 0)
})

test('unmounting the panel while a prompt is open restores background attributes', async () => {
  const mounted = await mountGit()
  const header = scopedElement('dshgg-toolbar')
  const stage = scopedElement('dshgg-stage')
  await openDiscard(mounted)
  assert.equal(header.getAttribute('aria-hidden'), 'true')
  assert.equal(stage.getAttribute('aria-hidden'), 'true')
  await mounted.harness.dispose()
  assert.equal(header.getAttribute('aria-hidden'), null)
  assert.equal(header.hasAttribute('inert'), false)
  assert.equal(stage.getAttribute('aria-hidden'), null)
  assert.equal(stage.hasAttribute('inert'), false)
})

test('Tab and Shift+Tab cycle inside the dialog and pull outside focus back to its ends', async (t) => {
  const mounted = await mountGit()
  t.after(() => mounted.harness.dispose())
  const opener = inlineDiscard(mounted)
  mounted.harness.focus(opener)
  mounted.harness.click(opener)
  await mounted.harness.flush()
  const { dialog, footer } = floatingPanel(mounted.harness)
  const controls = collectElements(footer, (element) => element.type === 'button')
  const cancel = controls[0]
  const submit = controls[1]
  assert.ok(cancel && submit)
  assert.equal(focusedElement(), cancel, 'Cancel keeps initial focus')
  assert.equal(documentKeydown('Tab').prevented, true)
  assert.equal(focusedElement(), submit, 'Tab moves to the next dialog control')
  assert.equal(documentKeydown('Tab').prevented, true)
  assert.equal(focusedElement(), cancel, 'Tab wraps from the last control to the first')
  assert.equal(documentKeydown('Tab', { shiftKey: true }).prevented, true)
  assert.equal(focusedElement(), submit, 'Shift+Tab wraps from the first control to the last')
  assert.equal(documentKeydown('Tab', { shiftKey: true }).prevented, true)
  assert.equal(focusedElement(), cancel, 'Shift+Tab moves backward')

  mounted.harness.blur(cancel)
  assert.equal(document.activeElement, document.body)
  assert.equal(documentKeydown('Tab').prevented, true, 'outside focus does not escape the trap')
  assert.equal(focusedElement(), cancel, 'Tab from outside returns to the first control')
  mounted.harness.blur(cancel)
  assert.equal(documentKeydown('Tab', { shiftKey: true }).prevented, true)
  assert.equal(focusedElement(), submit, 'Shift+Tab from outside returns to the last control')

  const domDialog = dialog.domNode
  assert.ok(domDialog instanceof HTMLElement)
  const hidden = document.createElement('button')
  hidden.setAttribute('hidden', '')
  const ariaHidden = document.createElement('button')
  ariaHidden.setAttribute('aria-hidden', 'true')
  const inertWrap = document.createElement('div')
  inertWrap.setAttribute('inert', '')
  const inertButton = document.createElement('button')
  inertWrap.append(inertButton)
  const disabled = document.createElement('button')
  disabled.disabled = true
  mounted.harness.act(() => {
    domDialog.append(hidden, ariaHidden, inertWrap, disabled)
  })
  assert.equal(documentKeydown('Tab').prevented, true)
  assert.equal(
    focusedElement(),
    cancel,
    'hidden, inert, aria-hidden and disabled controls are skipped',
  )
})

test('the dialog container takes focus when no enabled control remains', async (t) => {
  const mounted = await mountGit()
  t.after(() => mounted.harness.dispose())
  await openDiscard(mounted)
  const { dialog } = floatingPanel(mounted.harness)
  const domDialog = dialog.domNode
  assert.ok(domDialog instanceof HTMLElement)
  const buttons = Array.from(domDialog.querySelectorAll<HTMLButtonElement>('button'))
  assert.ok(buttons.length >= 2)
  mounted.harness.act(() => {
    for (const button of buttons) button.disabled = true
  })
  mounted.harness.blur(focusedElement() ?? undefined)
  assert.equal(documentKeydown('Tab').prevented, true)
  assert.equal(document.activeElement, domDialog, 'the dialog container is the fallback focus stop')
  assert.equal(documentKeydown('Tab', { shiftKey: true }).prevented, true)
  assert.equal(document.activeElement, domDialog)
})

test('document Escape closes an idle prompt from outside the dialog and restores the opener', async (t) => {
  const mounted = await mountGit()
  t.after(() => mounted.harness.dispose())
  const opener = inlineDiscard(mounted)
  const external = document.createElement('button')
  external.textContent = 'outside'
  document.body.appendChild(external)
  t.after(() => external.remove())
  mounted.harness.focus(opener)
  mounted.harness.click(opener)
  await mounted.harness.flush()
  floatingPanel(mounted.harness)
  mounted.harness.act(() => external.focus())
  assert.equal(document.activeElement, external, 'focus moved outside the dialog')
  const result = documentKeydown('Escape', { target: external })
  assert.equal(result.prevented, true)
  assert.equal(result.stopped, true)
  await mounted.harness.flush()
  assert.equal(focusedElement(), opener, 'focus returns to the inline opener')
  await finishMotion(mounted.harness)
  assert.equal(mounted.harness.findAll((element) => element.props.role === 'alertdialog').length, 0)
  assert.equal(mounted.calls.filter((call) => call.op === 'discard').length, 0)

  mounted.harness.click(opener)
  await mounted.harness.flush()
  floatingPanel(mounted.harness)
  mounted.harness.blur(focusedElement() ?? undefined)
  assert.equal(document.activeElement, document.body)
  const fromBody = documentKeydown('Escape')
  assert.equal(fromBody.prevented, true)
  await finishMotion(mounted.harness)
  assert.equal(focusedElement(), opener, 'focus returns after Escape from the body')
})

test('IME Escape does not close or prevent default while stopping propagation', async (t) => {
  const mounted = await mountGit()
  t.after(() => mounted.harness.dispose())
  await openDiscard(mounted)
  const { dialog } = floatingPanel(mounted.harness)
  const domDialog = dialog.domNode
  assert.ok(domDialog instanceof HTMLElement)
  const composing = documentKeydown('Escape', { isComposing: true })
  assert.equal(composing.prevented, false)
  assert.equal(composing.stopped, true, 'the prompt still keeps Escape from the card beneath')
  const legacy = documentKeydown('Escape', { keyCode: 229 })
  assert.equal(legacy.prevented, false)
  assert.equal(legacy.stopped, true)
  mounted.harness.act(() => {
    domDialog.dispatchEvent(new Event('compositionstart', { bubbles: true }))
  })
  const tracked = documentKeydown('Escape')
  assert.equal(tracked.prevented, false, 'tracked composition keeps ordinary Escape open')
  assert.equal(tracked.stopped, true)
  mounted.harness.act(() => {
    domDialog.dispatchEvent(new Event('compositionend', { bubbles: true }))
  })
  floatingPanel(mounted.harness)
  const closing = documentKeydown('Escape')
  assert.equal(closing.prevented, true)
  await finishMotion(mounted.harness)
  assert.equal(mounted.harness.findAll((element) => element.props.role === 'alertdialog').length, 0)
})

test('busy Escape is consumed without closing and the busy tab loop keeps aria-disabled controls', async (t) => {
  let release = () => {}
  const pending = new Promise<void>((resolve) => {
    release = resolve
  })
  const mounted = await mountGit({
    pending: { op: 'create-branch', until: pending },
  })
  t.after(async () => {
    release()
    await mounted.harness.flush()
    await mounted.harness.dispose()
  })
  await runMenuAction(mounted.components, graphMenuTarget(mounted), 'create-branch')
  await mounted.harness.flush()
  const input = mounted.harness.findAll(
    (element) => element.props['aria-label'] === 'menu.referenceName',
  )[0]
  assert.ok(input)
  mounted.harness.change(input, 'busy-branch')
  await mounted.harness.flush()
  mounted.harness.click(buttonContaining(mounted.harness, 'menu.createBranch'))
  await mounted.harness.flush()
  const { dialog, footer } = floatingPanel(mounted.harness)
  assert.equal(dialog.props['aria-busy'], true)
  const controls = collectElements(footer, (element) => element.type === 'button')
  const cancel = controls[0]
  const submit = controls[1]
  assert.ok(cancel && submit)
  assert.equal(cancel.props['aria-disabled'], 'true')
  assert.equal(submit.props['aria-disabled'], 'true')
  assert.equal(submit.props.disabled, false, 'busy controls stay focusable')
  mounted.harness.focus(cancel)
  assert.equal(documentKeydown('Tab').prevented, true)
  assert.equal(focusedElement(), submit, 'a busy aria-disabled submit stays in the tab order')
  assert.equal(documentKeydown('Tab').prevented, true)
  assert.equal(focusedElement(), input, 'Tab continues from the busy footer to the first field')

  mounted.harness.blur(input)
  assert.equal(document.activeElement, document.body)
  const busyEscape = documentKeydown('Escape')
  assert.equal(busyEscape.prevented, true, 'busy Escape is still consumed')
  assert.equal(busyEscape.stopped, true)
  floatingPanel(mounted.harness)
  assert.equal(mounted.calls.filter((call) => call.op === 'create-branch').length, 1)
  release()
  await finishMotion(mounted.harness)
})

test('a confirm opened from an auto-focused menu item returns to its menu trigger', async (t) => {
  const mounted = await mountGit()
  t.after(() => mounted.harness.dispose())
  const trigger = workspaceButton(mounted, 'menu.more')
  await openWorkspaceMenu(mounted)
  assert.ok(focusedInMenu(), 'the menu focuses its first command')
  await openToolbarGroup(mounted, 'scm.changes')
  mounted.harness.click(remoteMenuItem(mounted, 'actions.discardAll'))
  await mounted.harness.flush()
  floatingPanel(mounted.harness)
  assert.equal(documentKeydown('Escape').prevented, true)
  await finishMotion(mounted.harness)
  assert.equal(focusedElement(), trigger, 'the menu trigger is the confirmation opener')
})

test('a reference form opened from an auto-focused menu item returns to its menu trigger', async (t) => {
  const mounted = await mountGit()
  t.after(() => mounted.harness.dispose())
  const trigger = workspaceButton(mounted, 'menu.more')
  await openWorkspaceMenu(mounted)
  assert.ok(focusedInMenu())
  await openToolbarGroup(mounted, 'scm.branch')
  mounted.harness.click(remoteMenuItem(mounted, 'branch.create'))
  await mounted.harness.flush()
  const { dialog } = floatingPanel(mounted.harness)
  assert.equal(dialog.props['aria-label'], 'menu.createBranch')
  mounted.harness.click(buttonByText(mounted.harness, 'action.cancel'))
  await finishMotion(mounted.harness)
  assert.equal(focusedElement(), trigger, 'the menu trigger is the reference opener')
})

test('a Source Control form opened from an auto-focused menu item returns to its menu trigger', async (t) => {
  const mounted = await mountGit()
  t.after(() => mounted.harness.dispose())
  const trigger = workspaceButton(mounted, 'menu.more')
  await openWorkspaceMenu(mounted)
  assert.ok(focusedInMenu())
  mounted.harness.click(remoteMenuItem(mounted, 'scm.clone'))
  await mounted.harness.flush()
  const { dialog } = floatingPanel(mounted.harness)
  assert.equal(dialog.props['aria-label'], 'scm.cloneTitle')
  mounted.harness.click(buttonByText(mounted.harness, 'action.cancel'))
  await finishMotion(mounted.harness)
  assert.equal(focusedElement(), trigger, 'the menu trigger is the SCM form opener')
})

test('a successful Source Control form closes and returns to its menu trigger', async (t) => {
  const mounted = await mountGit()
  t.after(() => mounted.harness.dispose())
  const trigger = workspaceButton(mounted, 'menu.more')
  await openWorkspaceMenu(mounted)
  mounted.harness.click(remoteMenuItem(mounted, 'scm.clone'))
  await mounted.harness.flush()
  floatingPanel(mounted.harness)
  const url = dialogInput(mounted, 'scm.cloneUrl')
  assert.ok(url)
  mounted.harness.change(url, 'https://example.test/new.git')
  await mounted.harness.flush()
  mounted.harness.click(buttonContaining(mounted.harness, 'scm.cloneAction'))
  await mounted.harness.flush()
  await finishMotion(mounted.harness)
  assert.equal(mounted.calls.filter((call) => call.op === 'clone').length, 1)
  assert.ok(focusedElement() === trigger, 'successful form completion restores the opener')
})

test('a remote form opened from an auto-focused menu item returns to its menu trigger on cancel and success', async (t) => {
  const mounted = await mountGit({ menuService: true })
  t.after(() => mounted.harness.dispose())
  const trigger = workspaceButton(mounted, 'menu.more')
  await openWorkspaceMenu(mounted)
  await openToolbarGroup(mounted, 'scm.remotes')
  assert.ok(focusedInMenu())
  mounted.harness.click(remoteMenuItem(mounted, 'remote.add'))
  await mounted.harness.flush()
  const { dialog } = floatingPanel(mounted.harness)
  assert.equal(dialog.props['aria-label'], 'remote.addTitle')
  assert.equal(documentKeydown('Escape').prevented, true)
  await finishMotion(mounted.harness)
  assert.equal(focusedElement(), trigger, 'cancelling remote add restores its menu trigger')

  await openWorkspaceMenu(mounted)
  await openToolbarGroup(mounted, 'scm.remotes')
  mounted.harness.click(remoteMenuItem(mounted, 'remote.add'))
  await mounted.harness.flush()
  floatingPanel(mounted.harness)
  const name = dialogInput(mounted, 'remote.nameField')
  const url = dialogInput(mounted, 'remote.urlField')
  assert.ok(name && url)
  mounted.harness.change(name, 'upstream')
  mounted.harness.change(url, 'https://example.test/up.git')
  await mounted.harness.flush()
  mounted.harness.click(buttonContaining(mounted.harness, 'remote.addAction'))
  await mounted.harness.flush()
  await finishMotion(mounted.harness)
  assert.equal(mounted.harness.findAll((element) => element.props.role === 'alertdialog').length, 0)
  assert.equal(focusedElement(), trigger, 'successful remote add restores its menu trigger')
})

test('a publish form opened from the graph menu returns to the graph menu trigger', async (t) => {
  const many: RemotesResult = {
    remotes: [
      {
        name: 'origin',
        fetchUrl: 'https://example.test/repo.git',
        pushUrl: 'https://example.test/repo.git',
      },
      {
        name: 'upstream',
        fetchUrl: 'https://example.test/up.git',
        pushUrl: 'https://example.test/up.git',
      },
    ],
  }
  const mounted = await mountGit({
    status: createStatus({ repo: createRepo({ upstream: null }) }),
    remotes: many,
  })
  t.after(() => mounted.harness.dispose())
  const trigger = graphHeaderButton(mounted, 'menu.more')
  await openRemoteMenu(mounted)
  assert.ok(focusedInMenu())
  mounted.harness.click(remoteMenuItem(mounted, 'remote.publishBranch'))
  await mounted.harness.flush()
  const { dialog } = floatingPanel(mounted.harness)
  assert.equal(dialog.props['aria-label'], 'remote.publishTitle')
  mounted.harness.click(buttonContaining(mounted.harness, 'remote.publishAction'))
  await mounted.harness.flush()
  await finishMotion(mounted.harness)
  assert.equal(focusedElement(), trigger, 'successful publish restores the graph menu trigger')
})

test('a Remove Remote form opened from an auto-focused menu item returns to its menu trigger', async (t) => {
  const mounted = await mountGit({ menuService: true })
  t.after(() => mounted.harness.dispose())
  const trigger = workspaceButton(mounted, 'menu.more')
  await openWorkspaceMenu(mounted)
  await openToolbarGroup(mounted, 'scm.remotes')
  mounted.harness.click(remoteMenuItem(mounted, 'remote.remove'))
  await mounted.harness.flush()
  const { dialog } = floatingPanel(mounted.harness)
  assert.equal(dialog.props['aria-label'], 'remote.removeTitle')
  assert.equal(documentKeydown('Escape').prevented, true)
  await finishMotion(mounted.harness)
  assert.ok(focusedElement() === trigger, 'cancelling remote removal restores its menu trigger')
})

test('replacing a remote form with a newer prompt keeps focus inside the newer prompt', async (t) => {
  const mounted = await mountGit({ menuService: true })
  t.after(() => mounted.harness.dispose())
  const trigger = workspaceButton(mounted, 'menu.more')
  await openWorkspaceMenu(mounted)
  await openToolbarGroup(mounted, 'scm.remotes')
  mounted.harness.click(remoteMenuItem(mounted, 'remote.add'))
  await mounted.harness.flush()
  const first = floatingPanel(mounted.harness)
  assert.equal(first.dialog.props['aria-label'], 'remote.addTitle')
  await openDiscard(mounted)
  const next = floatingPanel(mounted.harness)
  assert.equal(next.dialog.props['aria-label'], 'confirm.discardTitle')
  const focused = focusedElement()
  assert.ok(
    focused?.domNode !== undefined && next.dialog.domNode?.contains(focused.domNode) === true,
    'the newer prompt keeps its own focus',
  )
  assert.equal(documentKeydown('Escape').prevented, true)
  await finishMotion(mounted.harness)
  assert.notEqual(
    focusedElement()?.domNode,
    trigger.domNode,
    'the replaced remote form does not steal focus back to its old trigger',
  )
})
