import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { makeFailure } from '../src/client/data/caller.ts'
import type { PanelState } from '../src/client/panel/panel-model.ts'
import { INITIAL_PANEL_STATE, transitionPanel } from '../src/client/panel/panel-model.ts'
import { createPanelRuntime } from '../src/client/panel/panel-runtime.ts'
import type { ScmDialogState } from '../src/client/panel/scm-dialog.ts'
import type { InitObjectFormat, RepositoryEntry, SessionCall } from '../src/client/types/domain.ts'

function baseState(key = '/work/a', repoId = 'idA'): PanelState {
  return transitionPanel(INITIAL_PANEL_STATE, {
    type: 'repository/changed',
    key,
    repoId,
  }).state
}

function openScm(
  state: PanelState,
  value: ScmDialogState,
): {
  readonly state: PanelState
  readonly id: symbol
  readonly prompt: PanelState['surfaces']['prompt']
} {
  const id = Symbol('scm prompt')
  const opened = transitionPanel(state, {
    type: 'surfaces/event',
    event: {
      type: 'open-prompt',
      prompt: { kind: 'scm', value, id },
    },
  })
  return { state: opened.state, id, prompt: opened.state.surfaces.prompt }
}

function scopeOf(state: PanelState) {
  return {
    repoKey: state.repository.key,
    repoId: state.repository.repoId,
    epoch: state.repository.epoch,
    operationId: state.changes.busy?.id ?? 0,
  }
}

function scmValue(state: PanelState): ScmDialogState | null {
  const prompt = state.surfaces.prompt
  return prompt?.kind === 'scm' ? prompt.value : null
}

function repoEntry(
  repoId: string,
  root: string,
  relativePath: string,
  containsSession = false,
): RepositoryEntry {
  return {
    repoId,
    name: root.split('/').at(-1) ?? root,
    root,
    relativePath,
    containsSession,
    kind: 'repository',
  }
}

function statusOf(root: string) {
  return {
    repo: {
      root,
      cwd: '/work',
      branch: 'main',
      detached: false,
      unborn: false,
      upstream: null,
      ahead: 0,
      behind: 0,
      headOid: 'abc123',
    },
    files: [],
  }
}

function historyResult(root = '/work/a') {
  return {
    commits: [],
    hasMore: false,
    references: {
      current: { id: 'refs/heads/main', name: 'main', revision: root },
      remote: null,
      base: null,
    },
  }
}

function flush(): Promise<void> {
  return new Promise((resolve) => setImmediate(resolve))
}

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (error: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

describe('scm form editing model', () => {
  it('keeps the clone folder following the URL until the hook reports an edited path', () => {
    const opened = openScm(baseState(), { kind: 'clone', url: '', path: '' })
    const typed = transitionPanel(opened.state, {
      type: 'scm/clone-url-set',
      url: 'https://host/owner/repo.git',
      followPath: true,
    })
    assert.deepEqual(scmValue(typed.state), {
      kind: 'clone',
      url: 'https://host/owner/repo.git',
      path: 'repo',
    })
    assert.equal(typed.state.surfaces.prompt?.kind, 'scm')
    if (typed.state.surfaces.prompt?.kind === 'scm') {
      assert.equal(typed.state.surfaces.prompt.id, opened.id)
    }

    const trailing = transitionPanel(typed.state, {
      type: 'scm/clone-url-set',
      url: 'https://host/owner/other.git/',
      followPath: true,
    })
    const trailingValue = scmValue(trailing.state)
    assert.equal(trailingValue?.kind, 'clone')
    if (trailingValue?.kind === 'clone') assert.equal(trailingValue.path, 'other')

    const manual = transitionPanel(trailing.state, {
      type: 'scm/clone-path-set',
      path: 'custom',
    })
    const editedUrl = transitionPanel(manual.state, {
      type: 'scm/clone-url-set',
      url: 'https://host/owner/third.git',
      followPath: false,
    })
    assert.deepEqual(scmValue(editedUrl.state), {
      kind: 'clone',
      url: 'https://host/owner/third.git',
      path: 'custom',
    })

    const fallback = transitionPanel(
      openScm(baseState(), { kind: 'clone', url: '', path: '' }).state,
      { type: 'scm/clone-url-set', url: '/', followPath: true },
    )
    assert.deepEqual(scmValue(fallback.state), {
      kind: 'clone',
      url: '/',
      path: 'repository',
    })

    const init = openScm(baseState(), { kind: 'init', branch: 'main', objectFormat: 'sha1' })
    const ignored = transitionPanel(init.state, {
      type: 'scm/clone-url-set',
      url: 'https://host/repo.git',
      followPath: true,
    })
    assert.equal(ignored.state, init.state)
  })

  it('edits init, name, tag and ref fields on the matching open form only', () => {
    const init = openScm(baseState(), {
      kind: 'init',
      branch: 'main',
      objectFormat: 'sha1',
    })
    const patched = transitionPanel(init.state, {
      type: 'scm/init-set',
      patch: { branch: ' dev ', objectFormat: 'sha256' },
    })
    assert.deepEqual(scmValue(patched.state), {
      kind: 'init',
      branch: ' dev ',
      objectFormat: 'sha256',
    })
    if (patched.state.surfaces.prompt?.kind === 'scm') {
      assert.equal(patched.state.surfaces.prompt.id, init.id)
    }

    for (const value of [
      { kind: 'createBranchFrom', source: 'main', name: '' },
      { kind: 'renameBranch', branch: 'main', name: '' },
    ] as const) {
      const opened = openScm(baseState(), value)
      const edited = transitionPanel(opened.state, { type: 'scm/name-set', name: ' feature ' })
      const next = scmValue(edited.state)
      assert.equal(next?.kind, value.kind)
      if (next?.kind === 'createBranchFrom' || next?.kind === 'renameBranch') {
        assert.equal(next.name, ' feature ')
      }
      const ignoredTag = transitionPanel(edited.state, { type: 'scm/tag-set', tag: 'v1' })
      assert.equal(ignoredTag.state, edited.state)
    }

    const tag = openScm(baseState(), { kind: 'deleteRemoteTag', remote: 'origin', tag: '' })
    const tagged = transitionPanel(tag.state, { type: 'scm/tag-set', tag: ' v1 ' })
    assert.deepEqual(scmValue(tagged.state), {
      kind: 'deleteRemoteTag',
      remote: 'origin',
      tag: ' v1 ',
    })
    const tagIgnoredName = transitionPanel(tagged.state, { type: 'scm/name-set', name: 'x' })
    assert.equal(tagIgnoredName.state, tagged.state)

    const ref = openScm(baseState(), { kind: 'checkoutRef', ref: '' })
    const refSet = transitionPanel(ref.state, { type: 'scm/ref-set', ref: 'main~1' })
    assert.deepEqual(scmValue(refSet.state), { kind: 'checkoutRef', ref: 'main~1' })
    const refIgnored = transitionPanel(refSet.state, { type: 'scm/name-set', name: 'x' })
    assert.equal(refIgnored.state, refSet.state)

    const initIgnored = transitionPanel(init.state, { type: 'scm/ref-set', ref: 'main' })
    assert.equal(initIgnored.state, init.state)
  })

  it('keeps busy forms inert and closes only an idle scm prompt', () => {
    const opened = openScm(baseState(), {
      kind: 'clone',
      url: 'https://host/repo.git',
      path: 'repo',
    })
    const submitted = transitionPanel(opened.state, { type: 'scm/submit-requested' })
    const busy = submitted.state
    assert.equal(busy.changes.busy?.name, 'clone')
    const rejected = [
      transitionPanel(busy, {
        type: 'scm/clone-url-set',
        url: 'https://host/other.git',
        followPath: true,
      }),
      transitionPanel(busy, { type: 'scm/clone-path-set', path: 'other' }),
      transitionPanel(busy, { type: 'scm/init-set', patch: { branch: 'dev' } }),
      transitionPanel(busy, { type: 'scm/name-set', name: 'other' }),
      transitionPanel(busy, { type: 'scm/tag-set', tag: 'v1' }),
      transitionPanel(busy, { type: 'scm/ref-set', ref: 'main' }),
      transitionPanel(busy, { type: 'scm/close-requested' }),
      transitionPanel(busy, { type: 'scm/submit-requested' }),
      transitionPanel(busy, {
        type: 'surfaces/event',
        event: { type: 'close-prompt', kind: 'scm' },
      }),
      transitionPanel(busy, {
        type: 'surfaces/event',
        event: {
          type: 'update-prompt',
          prompt: {
            kind: 'scm',
            value: { kind: 'clone', url: 'changed', path: 'changed' },
            id: Symbol('replacement'),
          },
        },
      }),
      transitionPanel(busy, {
        type: 'surfaces/event',
        event: {
          type: 'open-prompt',
          prompt: {
            kind: 'scm',
            value: { kind: 'init', branch: 'main', objectFormat: 'sha1' },
            id: Symbol('replacement'),
          },
        },
      }),
    ]
    for (const result of rejected) {
      assert.equal(result.state, busy)
      assert.deepEqual(result.effects, [])
    }

    const idle = transitionPanel(opened.state, { type: 'scm/close-requested' })
    assert.equal(idle.state.surfaces.prompt, null)
    assert.equal(idle.state.changes.busy, null)
    assert.deepEqual(idle.effects, [])

    const escaped = transitionPanel(opened.state, {
      type: 'surfaces/event',
      event: { type: 'close-prompt', kind: 'scm' },
    })
    assert.equal(escaped.state.surfaces.prompt, null)
    assert.equal(escaped.state.changes.busy, null)
    assert.deepEqual(escaped.effects, [])

    const confirm = transitionPanel(opened.state, {
      type: 'surfaces/event',
      event: { type: 'open-prompt', prompt: { kind: 'confirm', value: { kind: 'undoCommit' } } },
    })
    const notOwned = transitionPanel(confirm.state, { type: 'scm/close-requested' })
    assert.equal(notOwned.state, confirm.state)
  })
})

describe('scm form submit intents', () => {
  it('submits each form with trimmed values, busy lock, notice and refresh policy', () => {
    const cases: ReadonlyArray<{
      readonly dialog: ScmDialogState
      readonly command: unknown
      readonly busy: string
      readonly notice: unknown
      readonly graph: boolean
      readonly refreshOnFailure: boolean
    }> = [
      {
        dialog: { kind: 'clone', url: ' https://host/repo.git ', path: ' repo ' },
        command: { kind: 'clone', url: 'https://host/repo.git', path: 'repo' },
        busy: 'clone',
        notice: { key: 'scm.cloneDone', params: { path: 'repo' } },
        graph: false,
        refreshOnFailure: false,
      },
      {
        dialog: { kind: 'init', branch: ' main ', objectFormat: 'sha256' },
        command: { kind: 'init', branch: 'main', objectFormat: 'sha256' },
        busy: 'init',
        notice: { key: 'scm.initDone', params: { branch: 'main' } },
        graph: true,
        refreshOnFailure: true,
      },
      {
        dialog: { kind: 'checkoutRef', ref: ' abc123 ' },
        command: { kind: 'checkout-ref', ref: 'abc123' },
        busy: 'checkout-ref',
        notice: { key: 'scm.checkoutDone', params: { name: 'abc123' } },
        graph: true,
        refreshOnFailure: false,
      },
      {
        dialog: { kind: 'createBranchFrom', source: 'main', name: ' feature ' },
        command: { kind: 'create-branch-from', source: 'main', name: 'feature' },
        busy: 'createBranchFrom',
        notice: { key: 'menu.branchCreated', params: { name: 'feature' } },
        graph: true,
        refreshOnFailure: false,
      },
      {
        dialog: { kind: 'renameBranch', branch: 'old', name: ' next ' },
        command: { kind: 'rename-branch', name: 'next' },
        busy: 'renameBranch',
        notice: { key: 'scm.renamedBranch', params: { name: 'next' } },
        graph: true,
        refreshOnFailure: false,
      },
      {
        dialog: { kind: 'deleteRemoteTag', remote: 'origin', tag: ' v1 ' },
        command: { kind: 'delete-remote-tag', remote: 'origin', tag: 'v1' },
        busy: 'deleteRemoteTag',
        notice: { key: 'scm.deletedRemoteTag', params: { name: 'v1', remote: 'origin' } },
        graph: true,
        refreshOnFailure: false,
      },
    ]
    for (const testCase of cases) {
      const opened = openScm(baseState(), testCase.dialog)
      const result = transitionPanel(opened.state, { type: 'scm/submit-requested' })
      assert.equal(result.state.changes.busy?.name, testCase.busy)
      assert.deepEqual(result.state.write.active?.command, testCase.command)
      assert.deepEqual(result.state.write.active?.notice, testCase.notice)
      assert.equal(result.state.write.active?.graph, testCase.graph)
      assert.equal(result.state.write.active?.refreshOnFailure, testCase.refreshOnFailure)
      assert.equal(result.state.write.active?.branchRefresh, 'reset')
      assert.equal(result.state.write.active?.scmPromptId, opened.id)
      assert.equal(result.state.surfaces.prompt, opened.prompt)
      assert.deepEqual(result.effects, [
        {
          type: 'write-command',
          scope: scopeOf(result.state),
          command: testCase.command,
        },
      ])
      const again = transitionPanel(result.state, { type: 'scm/submit-requested' })
      assert.equal(again.state, result.state)
      assert.deepEqual(again.effects, [])
    }
  })

  it('rejects empty and whitespace-only fields without writing', () => {
    const invalid: readonly ScmDialogState[] = [
      { kind: 'clone', url: '   ', path: 'repo' },
      { kind: 'clone', url: 'https://host/repo.git', path: '   ' },
      { kind: 'init', branch: '   ', objectFormat: 'sha1' },
      { kind: 'checkoutRef', ref: '   ' },
      { kind: 'createBranchFrom', source: 'main', name: '   ' },
      { kind: 'renameBranch', branch: 'main', name: '   ' },
      { kind: 'deleteRemoteTag', remote: 'origin', tag: '   ' },
    ]
    for (const dialog of invalid) {
      const opened = openScm(baseState(), dialog)
      const result = transitionPanel(opened.state, { type: 'scm/submit-requested' })
      assert.equal(result.state, opened.state)
      assert.equal(result.state.changes.busy, null)
      assert.deepEqual(result.effects, [])
    }
  })
})

describe('scm form completion policy', () => {
  it('closes the target scm prompt on success and orders discovery, branch and refresh effects', () => {
    const cloneOpened = openScm(baseState(), {
      kind: 'clone',
      url: ' https://host/repo.git ',
      path: ' repo ',
    })
    const cloneSubmitted = transitionPanel(cloneOpened.state, {
      type: 'scm/submit-requested',
    })
    const cloneScope = scopeOf(cloneSubmitted.state)
    const cloned = transitionPanel(cloneSubmitted.state, {
      type: 'changes/write-succeeded',
      operationId: cloneScope.operationId,
      epoch: cloneScope.epoch,
      result: { ok: true, path: 'repo', repoId: 'idNew' },
    })
    assert.equal(cloned.state.surfaces.prompt, null)
    assert.equal(cloned.state.write.active?.scmPromptId, null)
    assert.equal(cloned.state.changes.busy?.name, 'clone')
    assert.deepEqual(cloned.effects, [
      {
        type: 'notify',
        notice: 'scm.cloneDone',
        params: { path: 'repo' },
        success: true,
      },
      { type: 'reload-repositories-after-write', scope: cloneScope, prefer: null },
      { type: 'refresh-branches-after-write', scope: cloneScope, mode: 'reset' },
      { type: 'refresh-status-after-write', scope: cloneScope },
      { type: 'finish-write', scope: cloneScope },
    ])

    const initOpened = openScm(baseState(), {
      kind: 'init',
      branch: ' main ',
      objectFormat: 'sha1',
    })
    const initSubmitted = transitionPanel(initOpened.state, {
      type: 'scm/submit-requested',
    })
    const initScope = scopeOf(initSubmitted.state)
    const initialized = transitionPanel(initSubmitted.state, {
      type: 'changes/write-succeeded',
      operationId: initScope.operationId,
      epoch: initScope.epoch,
      result: { ok: true, branch: 'main', repoId: 'created-id' },
    })
    assert.equal(initialized.state.surfaces.prompt, null)
    assert.deepEqual(initialized.effects, [
      {
        type: 'notify',
        notice: 'scm.initDone',
        params: { branch: 'main' },
        success: true,
      },
      {
        type: 'reload-repositories-after-write',
        scope: initScope,
        prefer: 'created-id',
      },
      { type: 'refresh-branches-after-write', scope: initScope, mode: 'reset' },
      { type: 'refresh-status-after-write', scope: initScope },
      { type: 'refresh-history-after-write', scope: initScope },
      { type: 'finish-write', scope: initScope },
    ])

    const fallbackSubmitted = transitionPanel(
      openScm(baseState(), { kind: 'init', branch: 'main', objectFormat: 'sha1' }).state,
      { type: 'scm/submit-requested' },
    )
    const fallbackScope = scopeOf(fallbackSubmitted.state)
    const fallback = transitionPanel(fallbackSubmitted.state, {
      type: 'changes/write-succeeded',
      operationId: fallbackScope.operationId,
      epoch: fallbackScope.epoch,
      result: { ok: true, branch: 'main' },
    })
    assert.deepEqual(fallback.effects[1], {
      type: 'reload-repositories-after-write',
      scope: fallbackScope,
      prefer: null,
    })

    for (const testCase of [
      {
        dialog: { kind: 'checkoutRef', ref: ' abc ' } as const,
        notice: { notice: 'scm.checkoutDone', params: { name: 'abc' } },
      },
      {
        dialog: { kind: 'createBranchFrom', source: 'main', name: ' feature ' } as const,
        notice: { notice: 'menu.branchCreated', params: { name: 'feature' } },
      },
      {
        dialog: { kind: 'renameBranch', branch: 'old', name: ' next ' } as const,
        notice: { notice: 'scm.renamedBranch', params: { name: 'next' } },
      },
      {
        dialog: { kind: 'deleteRemoteTag', remote: 'origin', tag: ' v1 ' } as const,
        notice: { notice: 'scm.deletedRemoteTag', params: { name: 'v1', remote: 'origin' } },
      },
    ]) {
      const opened = openScm(baseState(), testCase.dialog)
      const submitted = transitionPanel(opened.state, { type: 'scm/submit-requested' })
      const scope = scopeOf(submitted.state)
      const result = transitionPanel(submitted.state, {
        type: 'changes/write-succeeded',
        operationId: scope.operationId,
        epoch: scope.epoch,
        result: { ok: true },
      })
      assert.equal(result.state.surfaces.prompt, null)
      assert.deepEqual(result.effects, [
        { type: 'notify', ...testCase.notice, success: true },
        { type: 'refresh-branches-after-write', scope, mode: 'reset' },
        { type: 'refresh-status-after-write', scope },
        { type: 'refresh-history-after-write', scope },
        { type: 'finish-write', scope },
      ])
    }
  })

  it('closes only the prompt that owns the write and never closes a replacement twice', () => {
    const opened = openScm(baseState(), {
      kind: 'checkoutRef',
      ref: 'main',
    })
    const submitted = transitionPanel(opened.state, { type: 'scm/submit-requested' })
    const scope = scopeOf(submitted.state)
    const replacementPrompt = {
      kind: 'scm' as const,
      value: { kind: 'init' as const, branch: 'other', objectFormat: 'sha1' as InitObjectFormat },
      id: Symbol('newer scm prompt'),
    }
    const replacedState: PanelState = {
      ...submitted.state,
      surfaces: {
        ...submitted.state.surfaces,
        prompt: replacementPrompt,
      },
    }
    const replaced = transitionPanel(replacedState, {
      type: 'changes/write-succeeded',
      operationId: scope.operationId,
      epoch: scope.epoch,
      result: { ok: true },
    })
    assert.deepEqual(replaced.state.surfaces.prompt, replacementPrompt)
    assert.equal(replaced.state.write.active?.scmPromptId, null)

    const otherState: PanelState = {
      ...submitted.state,
      surfaces: {
        ...submitted.state.surfaces,
        prompt: { kind: 'confirm', value: { kind: 'undoCommit' } },
      },
    }
    const other = transitionPanel(otherState, {
      type: 'changes/write-succeeded',
      operationId: scope.operationId,
      epoch: scope.epoch,
      result: { ok: true },
    })
    assert.deepEqual(other.state.surfaces.prompt, {
      kind: 'confirm',
      value: { kind: 'undoCommit' },
    })

    const closed = transitionPanel(submitted.state, {
      type: 'changes/write-succeeded',
      operationId: scope.operationId,
      epoch: scope.epoch,
      result: { ok: true },
    })
    assert.equal(closed.state.surfaces.prompt, null)
    const reopened: PanelState = {
      ...closed.state,
      surfaces: { ...closed.state.surfaces, prompt: replacementPrompt },
    }
    const replayed = transitionPanel(reopened, {
      type: 'changes/write-succeeded',
      operationId: scope.operationId,
      epoch: scope.epoch,
      result: { ok: true },
    })
    assert.deepEqual(replayed.state.surfaces.prompt, replacementPrompt)
  })

  it('keeps the form and fields on failure and drops stale results', () => {
    const opened = openScm(baseState(), {
      kind: 'init',
      branch: ' main ',
      objectFormat: 'sha1',
    })
    const submitted = transitionPanel(opened.state, { type: 'scm/submit-requested' })
    const scope = scopeOf(submitted.state)
    const failure = { code: 'git-command-failed', message: 'bad branch' }
    const failed = transitionPanel(submitted.state, {
      type: 'changes/write-failed',
      operationId: scope.operationId,
      epoch: scope.epoch,
      failure,
    })
    assert.deepEqual(failed.state.surfaces.prompt, opened.prompt)
    assert.deepEqual(failed.state.changes.actionFailure, failure)
    assert.deepEqual(failed.effects, [
      { type: 'refresh-status-after-write', scope },
      { type: 'finish-write', scope },
    ])
    const finished = transitionPanel(failed.state, {
      type: 'changes/operation-finished',
      operationId: scope.operationId,
      epoch: scope.epoch,
    })
    assert.equal(finished.state.surfaces.prompt, submitted.state.surfaces.prompt)
    assert.equal(finished.state.changes.busy, null)

    for (const result of [
      transitionPanel(submitted.state, {
        type: 'changes/write-succeeded',
        operationId: scope.operationId + 1,
        epoch: scope.epoch,
        result: { ok: true },
      }),
      transitionPanel(submitted.state, {
        type: 'changes/write-succeeded',
        operationId: scope.operationId,
        epoch: scope.epoch + 1,
        result: { ok: true },
      }),
      transitionPanel(submitted.state, {
        type: 'changes/write-failed',
        operationId: scope.operationId + 1,
        epoch: scope.epoch,
        failure,
      }),
      transitionPanel(submitted.state, {
        type: 'changes/write-failed',
        operationId: scope.operationId,
        epoch: scope.epoch + 1,
        failure,
      }),
    ]) {
      assert.equal(result.state, submitted.state)
      assert.deepEqual(result.effects, [])
    }

    const switched = transitionPanel(finished.state, {
      type: 'repository/changed',
      key: '/work/b',
      repoId: 'idB',
    })
    const late = transitionPanel(switched.state, {
      type: 'changes/write-succeeded',
      operationId: scope.operationId,
      epoch: scope.epoch,
      result: { ok: true },
    })
    assert.equal(late.state, switched.state)
    assert.deepEqual(late.effects, [])
  })
})

describe('scm form runtime writes', () => {
  interface RuntimeFixture {
    readonly runtime: ReturnType<typeof createPanelRuntime>
    readonly calls: Array<{ readonly op: string; readonly payload?: Record<string, unknown> }>
    readonly notices: Array<{ readonly text: string; readonly success?: boolean }>
    readonly order: string[]
    setHandler(handler: (op: string, payload?: Record<string, unknown>) => Promise<unknown>): void
  }

  function createFixture(initialState: PanelState): RuntimeFixture {
    const calls: Array<{ readonly op: string; readonly payload?: Record<string, unknown> }> = []
    const notices: Array<{ readonly text: string; readonly success?: boolean }> = []
    const order: string[] = []
    let handler: (op: string, payload?: Record<string, unknown>) => Promise<unknown> = (op) => {
      if (op === 'status') return Promise.resolve(statusOf('/work/a'))
      if (op === 'history') return Promise.resolve(historyResult())
      if (op === 'repositories') {
        return Promise.resolve({
          sessionDirectory: '/work',
          repositories: [],
          truncated: false,
        })
      }
      return Promise.resolve({ ok: true })
    }
    const sessionCall = (async (
      op: Parameters<SessionCall>[0],
      payload?: Record<string, unknown>,
      _options?: unknown,
    ): Promise<unknown> => {
      calls.push({ op, ...(payload === undefined ? {} : { payload }) })
      order.push(op)
      return handler(op, payload)
    }) as SessionCall
    const runtime = createPanelRuntime({ initialState })
    runtime.reads.configure({
      sessionCall,
      notify: (text, success) => {
        notices.push({ text, ...(success === undefined ? {} : { success }) })
      },
      translate: (key, params) => (params === undefined ? key : `${key}:${JSON.stringify(params)}`),
    })
    return {
      runtime,
      calls,
      notices,
      order,
      setHandler(next) {
        handler = next
      },
    }
  }

  it('runs clone through sessionCall, starts discovery without awaiting it and keeps the selected repository', async () => {
    const opened = openScm(baseState(), {
      kind: 'clone',
      url: ' https://host/owner/repo.git ',
      path: ' repo ',
    })
    const fixture = createFixture(opened.state)
    fixture.setHandler((op) => {
      if (op === 'clone') return Promise.resolve({ ok: true, path: 'repo', repoId: 'idNew' })
      if (op === 'repositories') {
        return Promise.resolve({
          sessionDirectory: '/work',
          repositories: [
            repoEntry('idA', '/work/a', 'a', true),
            repoEntry('idNew', '/work/repo', 'repo'),
          ],
          truncated: false,
        })
      }
      if (op === 'status') return Promise.resolve(statusOf('/work/a'))
      if (op === 'history') return Promise.resolve(historyResult())
      return Promise.resolve({ ok: true })
    })
    const result = await fixture.runtime.writes.request({ type: 'scm/submit-requested' })
    assert.deepEqual(result, { ok: true, path: 'repo', repoId: 'idNew' })
    assert.deepEqual(fixture.order, ['clone', 'repositories', 'status'])
    assert.equal(fixture.calls[0]?.payload?.repoId, undefined)
    assert.deepEqual(fixture.calls[0], {
      op: 'clone',
      payload: { url: 'https://host/owner/repo.git', path: 'repo' },
    })
    assert.equal(fixture.calls[1]?.op, 'repositories')
    assert.equal(fixture.calls[1]?.payload, undefined)
    assert.equal(fixture.calls[2]?.op, 'status')
    assert.deepEqual(fixture.calls[2]?.payload, { repoId: 'idA' })
    assert.equal(fixture.notices[0]?.text, 'scm.cloneDone:{"path":"repo"}')
    assert.equal(fixture.notices[0]?.success, true)
    const state = fixture.runtime.store.getState()
    assert.equal(state.surfaces.prompt, null)
    assert.equal(state.changes.busy, null)
    assert.equal(state.repository.key, '/work/a')
    assert.equal(state.repository.repoId, 'idA')
    assert.equal(state.discovery.repositories.length, 2)
  })

  it('discovers and selects the default repository after cloning without a selected one', async () => {
    const opened = openScm(INITIAL_PANEL_STATE, {
      kind: 'clone',
      url: 'https://host/owner/repo.git',
      path: 'repo',
    })
    const fixture = createFixture(opened.state)
    fixture.setHandler((op) => {
      if (op === 'clone') return Promise.resolve({ ok: true, path: 'repo', repoId: 'idNew' })
      if (op === 'repositories') {
        return Promise.resolve({
          sessionDirectory: '/work',
          repositories: [repoEntry('idNew', '/work/repo', 'repo', true)],
          truncated: false,
        })
      }
      return Promise.resolve({ ok: true })
    })
    const result = await fixture.runtime.writes.request({ type: 'scm/submit-requested' })
    assert.deepEqual(result, { ok: true, path: 'repo', repoId: 'idNew' })
    await flush()
    const state = fixture.runtime.store.getState()
    assert.equal(state.surfaces.prompt, null)
    assert.equal(state.changes.busy, null)
    assert.equal(state.repository.key, '/work/repo')
    assert.equal(state.repository.repoId, 'idNew')
  })

  it('runs init through sessionCall, reloads discovery preferring the created repository and selects it', async () => {
    const opened = openScm(baseState(), {
      kind: 'init',
      branch: ' main ',
      objectFormat: 'sha256',
    })
    const fixture = createFixture(opened.state)
    fixture.setHandler((op) => {
      if (op === 'init') return Promise.resolve({ ok: true, branch: 'main', repoId: 'idNew' })
      if (op === 'repositories') {
        return Promise.resolve({
          sessionDirectory: '/work',
          repositories: [
            repoEntry('idA', '/work/a', 'a', true),
            repoEntry('idNew', '/work/new', 'new'),
          ],
          truncated: false,
        })
      }
      if (op === 'status') return Promise.resolve(statusOf('/work/a'))
      if (op === 'history') return Promise.resolve(historyResult())
      return Promise.resolve({ ok: true })
    })
    const result = await fixture.runtime.writes.request({ type: 'scm/submit-requested' })
    assert.deepEqual(result, { ok: true, branch: 'main', repoId: 'idNew' })
    assert.deepEqual(fixture.order, ['init', 'repositories', 'status', 'history'])
    assert.equal(fixture.calls[0]?.payload?.repoId, undefined)
    assert.deepEqual(fixture.calls[0], {
      op: 'init',
      payload: { branch: 'main', objectFormat: 'sha256' },
    })
    assert.equal(fixture.notices[0]?.text, 'scm.initDone:{"branch":"main"}')
    assert.equal(fixture.notices[0]?.success, true)
    await flush()
    const state = fixture.runtime.store.getState()
    assert.equal(state.surfaces.prompt, null)
    assert.equal(state.changes.busy, null)
    assert.equal(state.repository.key, '/work/new')
    assert.equal(state.repository.repoId, 'idNew')
  })

  it('keeps the busy lock independent of a slow discovery refresh and applies the preferred selection later', async () => {
    const opened = openScm(baseState(), {
      kind: 'init',
      branch: 'main',
      objectFormat: 'sha1',
    })
    const fixture = createFixture(opened.state)
    const repositories = deferred<{
      sessionDirectory: string
      repositories: RepositoryEntry[]
      truncated: boolean
    }>()
    fixture.setHandler((op) => {
      if (op === 'init') return Promise.resolve({ ok: true, branch: 'main', repoId: 'idNew' })
      if (op === 'repositories') return repositories.promise
      if (op === 'status') return Promise.resolve(statusOf('/work/a'))
      if (op === 'history') return Promise.resolve(historyResult())
      return Promise.resolve({ ok: true })
    })
    const result = await fixture.runtime.writes.request({ type: 'scm/submit-requested' })
    assert.deepEqual(result, { ok: true, branch: 'main', repoId: 'idNew' })
    assert.equal(fixture.runtime.store.getState().changes.busy, null)
    assert.equal(fixture.runtime.store.getState().repository.key, '/work/a')
    repositories.resolve({
      sessionDirectory: '/work',
      repositories: [
        repoEntry('idA', '/work/a', 'a', true),
        repoEntry('idNew', '/work/new', 'new'),
      ],
      truncated: false,
    })
    await flush()
    const state = fixture.runtime.store.getState()
    assert.equal(state.repository.key, '/work/new')
    assert.equal(state.repository.repoId, 'idNew')
  })

  it('keeps the form on init and clone failures, refreshes only init on failure and runs no discovery', async () => {
    for (const kind of ['init', 'clone'] as const) {
      const dialog: ScmDialogState =
        kind === 'init'
          ? { kind: 'init', branch: 'bad name', objectFormat: 'sha1' }
          : { kind: 'clone', url: 'https://host/repo.git', path: 'repo' }
      const opened = openScm(baseState(), dialog)
      const fixture = createFixture(opened.state)
      fixture.setHandler((op) => {
        if (op === kind) {
          return Promise.reject(makeFailure('git-command-failed', 'refused'))
        }
        if (op === 'status') return Promise.resolve(statusOf('/work/a'))
        return Promise.resolve({ ok: true })
      })
      const result = await fixture.runtime.writes.request({ type: 'scm/submit-requested' })
      assert.equal(result, undefined)
      const state = fixture.runtime.store.getState()
      assert.deepEqual(state.surfaces.prompt, opened.prompt)
      assert.equal(scmValue(state)?.kind, kind)
      assert.equal(state.changes.actionFailure?.code, 'git-command-failed')
      assert.equal(state.changes.busy, null)
      assert.deepEqual(
        fixture.calls.map((call) => call.op),
        kind === 'init' ? ['init', 'status'] : ['clone'],
      )
      assert.equal(fixture.notices.length, 0)
    }
  })

  it('closes an idle scm form without any write', async () => {
    const opened = openScm(baseState(), {
      kind: 'checkoutRef',
      ref: 'main',
    })
    const fixture = createFixture(opened.state)
    await fixture.runtime.writes.request({ type: 'scm/close-requested' })
    assert.equal(fixture.runtime.store.getState().surfaces.prompt, null)
    assert.equal(fixture.runtime.store.getState().changes.busy, null)
    assert.deepEqual(fixture.calls, [])
    assert.deepEqual(fixture.notices, [])
  })
})
