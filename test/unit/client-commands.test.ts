/**
 * Direct unit tests for the shared menu commands.
 *
 * These import the pure declarations, the availability rules and the runner
 * directly — no React, no DOM, no built bundle. They pin the order every menu
 * command follows, the guard matrix, and the promise the shared table makes:
 * both menus send the same request for the same command.
 */

import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { CHECKOUT_COMMANDS } from '../../src/client/panel/commands/checkout.ts'
import type {
  CommandContext,
  CommandSurface,
  PanelCommand,
} from '../../src/client/panel/commands/context.ts'
import { allows } from '../../src/client/panel/commands/predicates.ts'
import { REMOTE_COMMANDS } from '../../src/client/panel/commands/remote.ts'
import { delegate, runCommand } from '../../src/client/panel/commands/run.ts'
import { SCM_COMMANDS, SCM_SUBMISSIONS } from '../../src/client/panel/commands/scm.ts'
import type { Perform, PerformOptions } from '../../src/client/panel/hooks/useChangeActions.ts'
import type { PanelRefs } from '../../src/client/panel/menu.ts'
import type { RepositoryStatus, RpcCall } from '../../src/client/types/domain.ts'
import type { LocaleBinder } from '../../src/client/types/dsh.ts'

/** One recorded Host request. */
interface RecordedCall {
  readonly op: string
  readonly payload: unknown
}

/** One recorded busy-locked write. */
interface RecordedWrite {
  readonly name: string
  readonly options: PerformOptions<unknown>
}

/** A repository summary with the fields the guards read. */
function repository(overrides: Partial<RepositoryStatus> = {}): RepositoryStatus {
  return {
    root: '/repo',
    cwd: '/repo',
    branch: 'main',
    detached: false,
    unborn: false,
    upstream: 'origin/main',
    ahead: 0,
    behind: 0,
    headOid: 'a'.repeat(40),
    state: 'idle',
    ...overrides,
  }
}

/** One recording panel: its caller, refs, surface and what they saw. */
function recordingPanel(options: { repo?: RepositoryStatus | null; busy?: string | null } = {}) {
  const calls: RecordedCall[] = []
  const writes: RecordedWrite[] = []
  const events: string[] = []
  const confirmations: unknown[] = []
  const forms: unknown[] = []
  const call = ((op: string, payload?: unknown) => {
    calls.push({ op, payload })
    return Promise.resolve({ ok: true })
  }) as unknown as RpcCall
  const refs = {
    inFlight: { current: false },
    busy: { current: options.busy ?? null },
    confirm: { current: null },
    mounted: { current: true },
    watching: { current: false },
    wrap: { current: null },
  } as PanelRefs
  const t: LocaleBinder = (key, params) =>
    params === undefined ? key : `${key}:${JSON.stringify(params)}`
  const context: CommandContext = {
    call,
    t,
    repo: 'repo' in options ? (options.repo ?? null) : repository(),
    refs,
  }
  const perform = ((name: string, operation: () => Promise<unknown>, actionOptions = {}) => {
    events.push(`perform:${name}`)
    writes.push({ name, options: actionOptions as PerformOptions<unknown> })
    return operation()
  }) as Perform
  const surface: CommandSurface = {
    prepare: () => {
      events.push('prepare')
    },
    perform,
    setConfirm: (confirm) => {
      events.push('confirm')
      confirmations.push(confirm)
    },
    openForm: (dialog) => {
      events.push('form')
      forms.push(dialog)
    },
  }
  return { calls, writes, events, confirmations, forms, context, surface, refs }
}

describe('availability rules', () => {
  const cases: readonly {
    readonly guard: Parameters<typeof allows>[0]
    readonly repo: RepositoryStatus | null
    readonly busy?: string | null
    readonly allowed: boolean
  }[] = [
    { guard: 'idle', repo: null, allowed: true },
    { guard: 'idle', repo: null, busy: 'stage', allowed: false },
    { guard: 'no-repository', repo: null, allowed: true },
    { guard: 'no-repository', repo: null, busy: 'stage', allowed: false },
    { guard: 'no-repository', repo: repository(), allowed: false },
    { guard: 'repository', repo: null, allowed: false },
    { guard: 'repository', repo: repository({ detached: true }), allowed: true },
    { guard: 'branch', repo: repository({ detached: true }), allowed: false },
    { guard: 'branch', repo: repository({ unborn: true }), allowed: false },
    { guard: 'branch', repo: repository(), allowed: true },
    { guard: 'upstream', repo: repository({ upstream: null }), allowed: false },
    { guard: 'upstream', repo: repository(), allowed: true },
    { guard: 'head', repo: repository({ unborn: true }), allowed: false },
    { guard: 'head', repo: repository({ headOid: null }), allowed: false },
    { guard: 'head', repo: repository(), allowed: true },
    { guard: 'commit', repo: repository({ unborn: true, headOid: null }), allowed: false },
    { guard: 'rebase', repo: repository({ state: 'merge' }), allowed: false },
    { guard: 'rebase', repo: repository({ state: 'rebase' }), allowed: true },
  ]

  for (const { guard, repo, busy, allowed } of cases) {
    test(`${guard} on ${repo === null ? 'no repository' : JSON.stringify({ ...repo, root: undefined, cwd: undefined })} is ${allowed ? 'allowed' : 'refused'}${busy === undefined ? '' : ' while busy'}`, () => {
      const panel = recordingPanel({ repo, busy: busy ?? null })
      assert.equal(allows(guard, panel.context), allowed)
    })
  }
})

describe('the runner', () => {
  test('a write retires the surface first, then runs through the busy lock', async () => {
    const panel = recordingPanel()
    runCommand(REMOTE_COMMANDS.pull, panel.context, panel.surface, undefined)
    await Promise.resolve()
    assert.deepEqual(panel.events, ['prepare', 'perform:pull'])
    assert.deepEqual(panel.calls, [{ op: 'pull', payload: { rebase: false } }])
    assert.deepEqual(panel.writes[0]?.options, {
      notice: 'remote.pullDone',
      graph: true,
      refreshOnFailure: true,
    })
  })

  test('a refused guard retires nothing and sends nothing', () => {
    const panel = recordingPanel({ busy: 'stage' })
    runCommand(REMOTE_COMMANDS.pull, panel.context, panel.surface, undefined)
    assert.deepEqual(panel.events, [])
    assert.deepEqual(panel.calls, [])
  })

  test('a silent invocation drops the notice and keeps the follow-up work', async () => {
    const panel = recordingPanel()
    const after = (): void => {
      panel.events.push('after')
    }
    runCommand(CHECKOUT_COMMANDS.checkout, panel.context, panel.surface, 'main', {
      silent: true,
      after,
    })
    await Promise.resolve()
    assert.deepEqual(panel.calls, [{ op: 'checkout', payload: { branch: 'main' } }])
    assert.deepEqual(panel.writes[0]?.options, { graph: true, after })
  })

  test('a confirmation opens through the surface without running Git', () => {
    const panel = recordingPanel()
    const command: PanelCommand<string> = {
      kind: 'confirm',
      guard: 'repository',
      confirm: (_context, tag: string) => ({ kind: 'deleteTag', tag }),
    }
    runCommand(command, panel.context, panel.surface, 'v1.0.0')
    assert.deepEqual(panel.events, ['prepare', 'confirm'])
    assert.deepEqual(panel.confirmations, [{ kind: 'deleteTag', tag: 'v1.0.0' }])
    assert.deepEqual(panel.calls, [])
  })

  test('a form opens through the surface without running Git', () => {
    const panel = recordingPanel()
    runCommand(CHECKOUT_COMMANDS.checkoutCommit, panel.context, panel.surface, undefined)
    assert.deepEqual(panel.events, ['prepare', 'form'])
    assert.deepEqual(panel.forms, [{ kind: 'checkoutRef', ref: '' }])
  })

  test('a surface that cannot open prompts refuses loudly instead of dropping the command', () => {
    const panel = recordingPanel()
    const surface: CommandSurface = {
      prepare: panel.surface.prepare,
      perform: panel.surface.perform,
    }
    assert.throws(() => {
      runCommand(CHECKOUT_COMMANDS.checkoutCommit, panel.context, surface, undefined)
    }, /this surface cannot open a form/)
  })

  test('a delegate runs after the surface retired', () => {
    const panel = recordingPanel()
    const seen: string[] = []
    runCommand(
      delegate<string>('repository', (name) => {
        seen.push(name)
      }),
      panel.context,
      panel.surface,
      'origin',
    )
    assert.deepEqual(panel.events, ['prepare'])
    assert.deepEqual(seen, ['origin'])
  })

  test('an invocation may replace the declared guard', async () => {
    const panel = recordingPanel({ busy: 'stage' })
    runCommand(CHECKOUT_COMMANDS.checkout, panel.context, panel.surface, 'main', {
      guard: 'none',
      silent: true,
    })
    await Promise.resolve()
    assert.deepEqual(panel.events, ['prepare', 'perform:checkout'])
    assert.deepEqual(panel.calls, [{ op: 'checkout', payload: { branch: 'main' } }])
    assert.deepEqual(panel.writes[0]?.options, { graph: true })
  })
})

describe('the shared remote table', () => {
  test('both menus send the same request, payload and notice for one command', async () => {
    const remoteMenu = recordingPanel()
    const scmMenu = recordingPanel()
    runCommand(REMOTE_COMMANDS.pull, remoteMenu.context, remoteMenu.surface, undefined)
    runCommand(REMOTE_COMMANDS.pull, scmMenu.context, scmMenu.surface, undefined)
    runCommand(REMOTE_COMMANDS.pullRebase, remoteMenu.context, remoteMenu.surface, undefined)
    runCommand(REMOTE_COMMANDS.pullRebase, scmMenu.context, scmMenu.surface, undefined)
    runCommand(REMOTE_COMMANDS.push, remoteMenu.context, remoteMenu.surface, undefined)
    runCommand(REMOTE_COMMANDS.push, scmMenu.context, scmMenu.surface, undefined)
    runCommand(REMOTE_COMMANDS.sync, remoteMenu.context, remoteMenu.surface, undefined)
    runCommand(REMOTE_COMMANDS.sync, scmMenu.context, scmMenu.surface, undefined)
    await Promise.resolve()
    assert.deepEqual(remoteMenu.calls, scmMenu.calls)
    assert.deepEqual(remoteMenu.writes, scmMenu.writes)
    assert.deepEqual(
      remoteMenu.calls.map((entry) => entry.op),
      ['pull', 'pull', 'push', 'sync'],
    )
  })

  test('the graph header fetches with pruning while the menu keeps its three fetches', () => {
    const panel = recordingPanel()
    runCommand(REMOTE_COMMANDS.fetchAllPrune, panel.context, panel.surface, undefined)
    runCommand(REMOTE_COMMANDS.fetch, panel.context, panel.surface, undefined)
    runCommand(REMOTE_COMMANDS.fetchPrune, panel.context, panel.surface, undefined)
    runCommand(REMOTE_COMMANDS.fetchAll, panel.context, panel.surface, undefined)
    assert.deepEqual(
      panel.calls.map((entry) => entry.op),
      ['fetch-all-prune', 'fetch', 'fetch-prune', 'fetch-all'],
    )
    assert.deepEqual(
      panel.writes.map((write) => write.name),
      ['fetch', 'fetch', 'fetch-prune', 'fetch-all'],
    )
  })

  test('a named remote keeps its payload and its notice placeholders', () => {
    const panel = recordingPanel()
    runCommand(REMOTE_COMMANDS.pullFrom, panel.context, panel.surface, {
      name: 'origin/main',
      remote: 'origin',
      branch: 'main',
    })
    runCommand(REMOTE_COMMANDS.pushTo, panel.context, panel.surface, 'origin')
    assert.deepEqual(panel.calls, [
      { op: 'pull-from', payload: { remote: 'origin', branch: 'main' } },
      { op: 'push-to', payload: { remote: 'origin' } },
    ])
    assert.deepEqual(
      panel.writes.map((write) => write.options.notice),
      ['scm.pulledFrom:{"ref":"origin/main"}', 'scm.pushedTo:{"remote":"origin"}'],
    )
  })
})

describe('the checkout table', () => {
  test('the menu hands the Host the row it read, the picker names the remote', () => {
    const panel = recordingPanel()
    const row = { name: 'origin/main', remote: 'origin', branch: 'main' }
    runCommand(CHECKOUT_COMMANDS.checkoutRemote, panel.context, panel.surface, row)
    runCommand(CHECKOUT_COMMANDS.checkoutTracking, panel.context, panel.surface, {
      remote: 'origin',
      branch: 'main',
    })
    assert.deepEqual(panel.calls, [
      { op: 'checkout-remote', payload: row },
      { op: 'checkout-remote', payload: { remote: 'origin', branch: 'main' } },
    ])
  })
})

describe('the New Repository commands', () => {
  test('the form opens only outside a repository with its option defaults', () => {
    const panel = recordingPanel({ repo: null })
    runCommand(SCM_COMMANDS.init, panel.context, panel.surface, undefined)
    assert.deepEqual(panel.events, ['prepare', 'form'])
    assert.deepEqual(panel.forms, [
      {
        kind: 'init',
        branch: 'main',
        gitignore: false,
        objectFormat: 'sha1',
        license: 'none',
        readme: false,
        initialCommit: false,
      },
    ])
    assert.deepEqual(panel.calls, [])

    const inside = recordingPanel()
    runCommand(SCM_COMMANDS.init, inside.context, inside.surface, undefined)
    assert.deepEqual(inside.events, [])
    assert.deepEqual(inside.forms, [])
  })

  test('the submit sends every option and refreshes on failure', async () => {
    const panel = recordingPanel({ repo: null })
    runCommand(SCM_SUBMISSIONS.init, panel.context, panel.surface, {
      branch: 'trunk',
      gitignore: true,
      objectFormat: 'sha256',
      license: 'BSD-3-Clause',
      readme: true,
      initialCommit: true,
    })
    await Promise.resolve()
    assert.deepEqual(panel.calls, [
      {
        op: 'init',
        payload: {
          branch: 'trunk',
          gitignore: true,
          objectFormat: 'sha256',
          license: 'BSD-3-Clause',
          readme: true,
          initialCommit: true,
        },
      },
    ])
    assert.deepEqual(panel.writes[0], {
      name: 'init',
      options: {
        notice: 'scm.initDone:{"branch":"trunk"}',
        graph: true,
        refreshOnFailure: true,
      },
    })
  })
})
