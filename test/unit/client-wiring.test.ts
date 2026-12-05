/**
 * Direct unit tests for the browser half's shared constants and the menu
 * trigger adapter.
 *
 * These import `src/client/constants.ts` and `src/client/menu/trigger.ts`
 * directly — no React, no plugin context, no built `client.js`. The route
 * invariant is checked against the Host module that registers the same path.
 */

import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { describe, test } from 'node:test'
import {
  DIFF_ID,
  DIFF_KIND,
  GIT_ID,
  GIT_KIND,
  GIT_SHORTCUT,
  MAX_RENDERED_DIFF_LINES,
  MENU_CONTRIBUTION_ID,
  MENU_TARGET,
  NS,
  nextPanelId,
  PACKAGE_ID,
  POLL_INTERVAL_MS,
  RPC_PATH,
} from '../../src/client/constants.ts'
import { resolveMenuActions } from '../../src/client/menu/actions.ts'
import { bindMenuTrigger, menuTarget } from '../../src/client/menu/trigger.ts'
import type {
  ContextMenuBindings,
  ContextMenuTriggerTarget,
  MenuTriggerHandlers,
} from '../../src/client/types/dsh.ts'
import { HEALTH_PATH, RPC_PATH as HOST_RPC_PATH } from '../../src/host/rpc.ts'

/** One captured target stand-in the binding recorder receives. */
type TriggerBindingCall = {
  target: ContextMenuTriggerTarget
  handlers: MenuTriggerHandlers | undefined
}

const manifest = JSON.parse(
  readFileSync(new URL('../../package.json', import.meta.url), 'utf8'),
) as { name: string }
/** Locale binder stand-in for the captured-value contract check. */
const t = (key: string): string => key

describe('constants', () => {
  test('the package id matches the manifest name and namespaces both tabs', () => {
    assert.equal(PACKAGE_ID, manifest.name)
    assert.equal(PACKAGE_ID, 'dsh-git-sidepanel')
    assert.equal(GIT_ID, `${PACKAGE_ID}/git`)
    assert.equal(DIFF_ID, `${PACKAGE_ID}/diff`)
  })

  test('tab kinds keep the package namespace, the locale namespace, and the shortcut id stable', () => {
    // The kind is a registry-wide key, not a private label: DSH admits one type
    // per kind and priority band, so a bare `git` would take the key another
    // sidebar plugin registers for its own Git tab and fail that plugin's load.
    assert.equal(GIT_KIND, 'dsh-git-sidepanel')
    assert.equal(DIFF_KIND, 'dsh-git-sidepanel-diff')
    assert.ok(GIT_KIND.startsWith(PACKAGE_ID))
    assert.ok(DIFF_KIND.startsWith(PACKAGE_ID))
    assert.equal(NS, 'gitSidepanel')
    assert.equal(GIT_SHORTCUT, 'workspace.git')
  })

  test('the client RPC path is the Host route without the leading slash', () => {
    assert.equal(RPC_PATH, 'api/dsh-git-sidepanel/rpc')
    assert.equal(RPC_PATH.startsWith('/'), false)
    assert.equal(`/${RPC_PATH}`, HOST_RPC_PATH)
    assert.equal(HOST_RPC_PATH, '/api/dsh-git-sidepanel/rpc')
    assert.equal(HEALTH_PATH, '/api/dsh-git-sidepanel/health')
    assert.notEqual(HEALTH_PATH, HOST_RPC_PATH)
  })

  test('menu ids and rendering limits stay stable', () => {
    assert.equal(MENU_TARGET, 'gitSidepanelItem')
    assert.equal(MENU_CONTRIBUTION_ID, 'git-sidepanel.actions')
    assert.equal(POLL_INTERVAL_MS, 5000)
    assert.equal(MAX_RENDERED_DIFF_LINES, 4000)
  })
})

describe('nextPanelId', () => {
  test('returns unique sequential panel ids', () => {
    const ids = Array.from({ length: 5 }, () => nextPanelId())
    assert.equal(new Set(ids).size, ids.length)
    for (let index = 0; index < ids.length; index += 1) {
      const id = ids[index]
      assert.ok(id, `no panel id at index ${index}`)
      assert.match(id, /^git-panel-\d+$/)
      if (index > 0) {
        const previous = ids[index - 1]
        assert.ok(previous, `no panel id at index ${index - 1}`)
        assert.equal(
          Number(id.slice('git-panel-'.length)),
          Number(previous.slice('git-panel-'.length)) + 1,
        )
      }
    }
  })
})

describe('menuTarget', () => {
  test('wraps the captured row value with the registered target kind', () => {
    assert.deepEqual(
      menuTarget('session-1', 'file', { section: 'changes', path: 'src/app.js', cwd: '/repo' }),
      {
        kind: 'gitSidepanelItem',
        value: {
          sessionId: 'session-1',
          kind: 'file',
          section: 'changes',
          path: 'src/app.js',
          cwd: '/repo',
        },
      },
    )
    assert.equal(menuTarget('session-1', 'file', {}).kind, MENU_TARGET)
  })

  test('merges panel and action detail into the captured value', () => {
    assert.deepEqual(
      menuTarget('session-1', 'section', {
        section: 'changes',
        busy: true,
        panelId: 'git-panel-1',
      }),
      {
        kind: MENU_TARGET,
        value: {
          sessionId: 'session-1',
          kind: 'section',
          section: 'changes',
          busy: true,
          panelId: 'git-panel-1',
        },
      },
    )
  })

  test('spreads detail last, so a detail field wins over the positional value', () => {
    const target = menuTarget('session-1', 'file', { sessionId: 'other-session', kind: 'section' })
    assert.deepEqual(target.value, { sessionId: 'other-session', kind: 'section' })
  })

  test('the contribution receives the captured value, never the wrapper (7cac4e6)', () => {
    const target = menuTarget('session-1', 'file', { section: 'changes', path: 'src/app.js' })
    // The shared registry calls `resolve(target.value, signal)`; handing the
    // wrapper to the resolver has no session id and must resolve nothing.
    assert.deepEqual(
      resolveMenuActions(target, t, () => {}),
      [],
    )
    assert.ok(resolveMenuActions(target.value, t, () => {}).length > 0)
  })
})

describe('bindMenuTrigger', () => {
  test('returns null when the slot did not provide the hook', () => {
    for (const hook of [undefined, null, {}, 'useContextMenu']) {
      assert.equal(bindMenuTrigger(hook), null, `hook ${String(hook)}`)
    }
  })

  test('returns null when the hook does not expose getTriggerProps', () => {
    const originalWarn = console.warn
    const warnings: unknown[][] = []
    console.warn = (...args: unknown[]) => {
      warnings.push(args)
    }
    try {
      for (const bindings of [undefined, null, {}, { getTriggerProps: 'not a function' }]) {
        assert.equal(
          bindMenuTrigger(() => bindings),
          null,
          `bindings ${JSON.stringify(bindings)}`,
        )
      }
    } finally {
      console.warn = originalWarn
    }
    assert.equal(warnings.length, 4, 'every unbindable hook shape is reported once')
    assert.equal(
      warnings[0]?.[0],
      '[git-sidepanel] context menus are unavailable: the host hook returned no trigger bindings',
    )
  })

  test('returns null and warns when the hook throws', () => {
    const originalWarn = console.warn
    const warnings: unknown[][] = []
    console.warn = (...args: unknown[]) => {
      warnings.push(args)
    }
    try {
      assert.equal(
        bindMenuTrigger(() => {
          throw new Error('menus unavailable')
        }),
        null,
      )
    } finally {
      console.warn = originalWarn
    }
    assert.equal(warnings.length, 1)
    const firstWarning = warnings[0]
    assert.ok(firstWarning, 'the unavailable menu hook should warn once')
    assert.equal(firstWarning[0], '[git-sidepanel] context menus are unavailable')
  })

  test('calls the hook once and passes the target and handlers through', () => {
    const calls: TriggerBindingCall[] = []
    const props: MenuTriggerHandlers = { tabIndex: -1, 'aria-haspopup': 'menu' }
    const factory = bindMenuTrigger(
      (): ContextMenuBindings => ({
        getTriggerProps(target, handlers = {}) {
          assert.ok(
            typeof target === 'object' && target !== null,
            'the binding receives a captured target',
          )
          calls.push({ target, handlers })
          return { target, handlers, ...handlers }
        },
      }),
    )
    assert.equal(typeof factory, 'function')
    assert.ok(factory)
    const target = menuTarget('session-1', 'file', {})
    const handlers: MenuTriggerHandlers = { tabIndex: -1 }
    const first = factory(target, handlers)
    const second = factory(target, props)
    assert.equal(calls.length, 2, 'the factory should call the host binding per invocation')
    const firstCall = calls[0]
    const secondCall = calls[1]
    assert.ok(firstCall, 'the first invocation should be recorded')
    assert.ok(secondCall, 'the second invocation should be recorded')
    assert.equal(firstCall.target, target)
    assert.equal(firstCall.handlers, handlers)
    assert.equal(secondCall.handlers, props)
    assert.equal(first.target, target)
    assert.equal(first.handlers, handlers)
    assert.deepEqual(second, { target, handlers: props, ...props })
  })
})
