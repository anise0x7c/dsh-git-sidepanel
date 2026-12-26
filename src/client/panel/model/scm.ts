/**
 * Source Control menu commands and form transitions.
 */

import { isStaged, isUnstaged } from '../../git/format.ts'
import type { ChangeEntry } from '../../types/domain.ts'
import type { ConfirmState } from '../confirm.ts'
import type { ScmDialogState } from '../scm-dialog.ts'
import { cloneFolderName } from '../scm-dialog.ts'
import { transitionSurfaces } from '../surfaces.ts'
import type { TransitionResult } from './effects.ts'
import type { PanelEvent, ScmMenuCommand } from './events.ts'
import type { CoreTransition } from './helpers.ts'
import { canStartWrite, selectCurrentRepo } from './selectors.ts'
import type {
  CommitMenuDialog,
  CommitMenuInvoker,
  NoticeSpec,
  PanelState,
  WriteCommand,
} from './state.ts'
import { beginWrite } from './write.ts'

/** Availability rule of one Source Control menu command. */
export type ScmCommandGuard =
  | 'idle'
  | 'no-repository'
  | 'repository'
  | 'commit'
  | 'rebase'
  | 'merge'
  | 'named'
  | 'head'
  | 'branch'

/** Whether the repository satisfies one Source Control command guard. */
export function scmGuard(state: PanelState, guard: ScmCommandGuard): boolean {
  const repo = selectCurrentRepo(state)
  if (guard === 'idle') return true
  if (guard === 'no-repository') return repo === null
  if (repo === null) return false
  if (guard === 'commit') return repo.headOid !== null
  if (guard === 'rebase') return repo.state === 'rebase'
  if (guard === 'merge') return repo.state === 'merge'
  if (guard === 'repository') return true
  if (guard === 'named') return repo.branch !== null
  if (guard === 'head') return repo.unborn !== true && repo.headOid !== null
  if (repo.detached === true || repo.unborn === true) return false
  return guard === 'branch'
}

/** Retire the menu and prompt the invoking Source Control row belonged to. */
export function prepareScmCommand(state: PanelState): PanelState {
  const surfaces = transitionSurfaces(state.surfaces, { type: 'prepare-command' })
  return surfaces === state.surfaces ? state : { ...state, surfaces }
}

/** Open one Source Control form and clear the previous action failure. */
export function openScmForm(state: PanelState, value: ScmDialogState): PanelState {
  const surfaces = transitionSurfaces(state.surfaces, {
    type: 'open-prompt',
    prompt: { kind: 'scm', value, id: Symbol('scm prompt') },
  })
  return { ...state, surfaces }
}

/** Open one reference form over the current surfaces and clear the failure. */
export function openReferenceForm(
  state: PanelState,
  dialog: CommitMenuDialog,
  invoker: CommitMenuInvoker | null,
): PanelState {
  const surfaces = transitionSurfaces(state.surfaces, {
    type: 'open-prompt',
    prompt: { kind: 'reference', value: { dialog, invoker, id: Symbol('reference prompt') } },
  })
  const changes =
    state.changes.actionFailure === null ? state.changes : { ...state.changes, actionFailure: null }
  return { ...state, surfaces, changes }
}

/** Open one confirmation over the current surfaces and clear the failure. */
export function openScmConfirm(state: PanelState, confirm: ConfirmState): PanelState {
  const surfaces = transitionSurfaces(state.surfaces, {
    type: 'open-prompt',
    prompt: { kind: 'confirm', value: confirm },
  })
  const changes =
    state.changes.actionFailure === null ? state.changes : { ...state.changes, actionFailure: null }
  return { ...state, surfaces, changes }
}

/** Begin one Source Control write after accepting its guard. */
export function beginScmWrite(
  state: PanelState,
  name: string,
  command: WriteCommand,
  options: {
    readonly notice: NoticeSpec
    readonly graph?: boolean
    readonly refreshOnFailure?: boolean
  },
): TransitionResult {
  return beginWrite(prepareScmCommand(state), name, command, {
    notice: options.notice,
    ...(options.graph === true ? { graph: true } : {}),
    ...(options.refreshOnFailure === true ? { refreshOnFailure: true } : {}),
    branchRefresh: 'reset',
  })
}

/** Files of the selected repository's status in one change group. */
export function scmEntries(
  state: PanelState,
  predicate: (entry: ChangeEntry) => boolean,
): ChangeEntry[] {
  const files = state.status.status?.files ?? []
  return files.filter(predicate)
}

/**
 * Decide and apply one Source Control menu command.
 * @param state - current panel state.
 * @param command - command the menu row asked for.
 * @returns next state and any write effect.
 */
export function transitionScmCommand(
  state: PanelState,
  command: ScmMenuCommand,
  core: CoreTransition,
): TransitionResult {
  if (!canStartWrite(state)) return { state, effects: [] }
  const reject: TransitionResult = { state, effects: [] }
  const repo = selectCurrentRepo(state)
  switch (command.kind) {
    case 'merge':
    case 'rebase': {
      if (!scmGuard(state, 'branch') || command.ref === '') return reject
      const merge = command.kind === 'merge'
      const commandKind: 'merge' | 'rebase' = merge ? 'merge' : 'rebase'
      return beginScmWrite(
        state,
        commandKind,
        merge ? { kind: 'merge', ref: command.ref } : { kind: 'rebase', ref: command.ref },
        {
          notice: {
            key: merge ? 'scm.merged' : 'scm.rebased',
            params: { ref: command.ref },
          },
          graph: true,
          refreshOnFailure: true,
        },
      )
    }
    case 'abort-rebase': {
      if (!scmGuard(state, 'rebase')) return reject
      return beginScmWrite(
        state,
        'rebase-abort',
        { kind: 'rebase-abort' },
        { notice: { key: 'commit.abortRebaseDone' }, graph: true },
      )
    }
    case 'abort-merge': {
      if (!scmGuard(state, 'merge')) return reject
      return {
        state: openScmConfirm(prepareScmCommand(state), { kind: 'abortMerge' }),
        effects: [],
      }
    }
    case 'stash':
    case 'stash-untracked':
    case 'stash-staged': {
      if (!scmGuard(state, 'repository')) return reject
      const includeUntracked = command.kind === 'stash-untracked'
      const staged = command.kind === 'stash-staged'
      const noticeKey =
        command.kind === 'stash-untracked'
          ? 'stash.doneUntracked'
          : command.kind === 'stash-staged'
            ? 'stash.doneStaged'
            : 'stash.done'
      return beginScmWrite(
        state,
        'stash',
        { kind: 'stash', includeUntracked, staged },
        { notice: { key: noticeKey }, graph: true },
      )
    }
    case 'apply-latest-stash':
    case 'apply-stash': {
      if (!scmGuard(state, 'repository')) return reject
      if (command.kind === 'apply-stash' && command.ref === '') return reject
      const ref = command.kind === 'apply-stash' ? command.ref : null
      return beginScmWrite(
        state,
        'stash-apply',
        { kind: 'stash-apply', ref },
        {
          notice: { key: 'stash.applied', params: { ref: ref ?? 'stash@{0}' } },
          graph: true,
        },
      )
    }
    case 'pop-latest-stash':
    case 'pop-stash': {
      if (!scmGuard(state, 'repository')) return reject
      if (command.kind === 'pop-stash' && command.ref === '') return reject
      const ref = command.kind === 'pop-stash' ? command.ref : null
      return beginScmWrite(
        state,
        'stash-pop',
        { kind: 'stash-pop', ref },
        {
          notice: { key: 'stash.popped', params: { ref: ref ?? 'stash@{0}' } },
          graph: true,
        },
      )
    }
    case 'checkout': {
      if (!scmGuard(state, 'repository') || command.branch === '') return reject
      return beginScmWrite(
        state,
        'checkout',
        { kind: 'checkout', branch: command.branch },
        {
          notice: { key: 'scm.checkoutDone', params: { name: command.branch } },
          graph: true,
        },
      )
    }
    case 'checkout-remote': {
      if (!scmGuard(state, 'repository') || command.remote === '' || command.branch === '') {
        return reject
      }
      const name = command.name === '' ? `${command.remote}/${command.branch}` : command.name
      return beginScmWrite(
        state,
        'checkout-remote',
        { kind: 'checkout-remote', remote: command.remote, branch: command.branch },
        {
          notice: { key: 'scm.checkoutDone', params: { name } },
          graph: true,
        },
      )
    }
    case 'checkout-ref': {
      if (!scmGuard(state, 'repository') || command.ref === '') return reject
      return beginScmWrite(
        state,
        'checkout-ref',
        { kind: 'checkout-ref', ref: command.ref },
        {
          notice: { key: 'scm.checkoutDetachedDone', params: { ref: command.ref } },
          graph: true,
        },
      )
    }
    case 'stage-all': {
      if (!scmGuard(state, 'repository')) return reject
      const entries = scmEntries(state, isUnstaged)
      if (entries.length === 0) return reject
      return core(prepareScmCommand(state), {
        type: 'changes/stage-requested',
        entries,
      })
    }
    case 'unstage-all': {
      if (!scmGuard(state, 'repository')) return reject
      const entries = scmEntries(state, isStaged)
      if (entries.length === 0) return reject
      return core(prepareScmCommand(state), {
        type: 'changes/unstage-requested',
        entries,
      })
    }
    case 'discard-all': {
      if (!scmGuard(state, 'repository')) return reject
      const entries = scmEntries(state, isUnstaged)
      if (entries.length === 0) return reject
      return {
        state: openScmConfirm(prepareScmCommand(state), { kind: 'discardAll', entries }),
        effects: [],
      }
    }
    case 'delete-remote-branch': {
      if (!scmGuard(state, 'repository')) return reject
      return {
        state: openScmConfirm(state, {
          kind: 'deleteRemoteBranch',
          remote: command.remote,
          branch: command.branch,
        }),
        effects: [],
      }
    }
    case 'undo-commit': {
      if (!scmGuard(state, 'commit')) return reject
      return { state: openScmConfirm(state, { kind: 'undoCommit' }), effects: [] }
    }
    case 'drop-stash': {
      if (!scmGuard(state, 'repository')) return reject
      return { state: openScmConfirm(state, { kind: 'dropStash', ref: command.ref }), effects: [] }
    }
    case 'drop-all-stashes': {
      if (!scmGuard(state, 'repository') || command.count <= 0) return reject
      return {
        state: openScmConfirm(state, { kind: 'dropAllStashes', count: command.count }),
        effects: [],
      }
    }
    case 'delete-tag': {
      if (!scmGuard(state, 'repository')) return reject
      return { state: openScmConfirm(state, { kind: 'deleteTag', tag: command.tag }), effects: [] }
    }
    case 'clone': {
      if (!scmGuard(state, 'idle')) return reject
      return {
        state: openScmForm(state, { kind: 'clone', url: '', path: '' }),
        effects: [],
      }
    }
    case 'init': {
      if (!scmGuard(state, 'no-repository')) return reject
      return {
        state: openScmForm(state, { kind: 'init', branch: 'main', objectFormat: 'sha1' }),
        effects: [],
      }
    }
    case 'checkout-commit': {
      if (!scmGuard(state, 'repository')) return reject
      return { state: openScmForm(state, { kind: 'checkoutRef', ref: '' }), effects: [] }
    }
    case 'create-branch-from': {
      if (!scmGuard(state, 'repository')) return reject
      return {
        state: openScmForm(state, {
          kind: 'createBranchFrom',
          source: command.source,
          name: '',
        }),
        effects: [],
      }
    }
    case 'rename-branch': {
      if (!scmGuard(state, 'named')) return reject
      return {
        state: openScmForm(state, {
          kind: 'renameBranch',
          branch: repo?.branch ?? '',
          name: '',
        }),
        effects: [],
      }
    }
    case 'delete-remote-tag': {
      if (!scmGuard(state, 'repository')) return reject
      return {
        state: openScmForm(state, {
          kind: 'deleteRemoteTag',
          remote: command.remote,
          tag: '',
        }),
        effects: [],
      }
    }
    case 'create-branch': {
      if (!scmGuard(state, 'head')) return reject
      return {
        state: openReferenceForm(
          state,
          { kind: 'createBranch', oid: repo?.headOid ?? '', name: '' },
          command.invoker,
        ),
        effects: [],
      }
    }
    case 'create-tag': {
      if (!scmGuard(state, 'head')) return reject
      return {
        state: openReferenceForm(
          state,
          { kind: 'createTag', oid: repo?.headOid ?? '', name: '', message: '' },
          command.invoker,
        ),
        effects: [],
      }
    }
    case 'delete-branch': {
      if (!scmGuard(state, 'repository')) return reject
      return {
        state: openReferenceForm(
          state,
          { kind: 'deleteBranch', branch: command.branch },
          command.invoker,
        ),
        effects: [],
      }
    }
  }
}

type ScmEvent = Extract<
  PanelEvent,
  {
    type:
      | 'scm/clone-url-set'
      | 'scm/clone-path-set'
      | 'scm/init-set'
      | 'scm/name-set'
      | 'scm/tag-set'
      | 'scm/ref-set'
      | 'scm/close-requested'
      | 'scm/submit-requested'
      | 'scm/command-requested'
  }
>

/**
 * Apply one Source Control form or menu-command event.
 */
export function transitionScm(
  state: PanelState,
  event: ScmEvent,
  core: CoreTransition,
): TransitionResult {
  switch (event.type) {
    case 'scm/clone-url-set': {
      if (state.changes.busy !== null) return { state, effects: [] }
      const prompt = state.surfaces.prompt
      if (prompt?.kind !== 'scm' || prompt.value.kind !== 'clone') {
        return { state, effects: [] }
      }
      const path = event.followPath ? cloneFolderName(event.url) : prompt.value.path
      if (prompt.value.url === event.url && prompt.value.path === path) {
        return { state, effects: [] }
      }
      const surfaces = transitionSurfaces(state.surfaces, {
        type: 'update-prompt',
        prompt: {
          kind: 'scm',
          value: { ...prompt.value, url: event.url, path },
          id: prompt.id,
        },
      })
      return { state: { ...state, surfaces }, effects: [] }
    }
    case 'scm/clone-path-set': {
      if (state.changes.busy !== null) return { state, effects: [] }
      const prompt = state.surfaces.prompt
      if (prompt?.kind !== 'scm' || prompt.value.kind !== 'clone') {
        return { state, effects: [] }
      }
      if (prompt.value.path === event.path) return { state, effects: [] }
      const surfaces = transitionSurfaces(state.surfaces, {
        type: 'update-prompt',
        prompt: {
          kind: 'scm',
          value: { ...prompt.value, path: event.path },
          id: prompt.id,
        },
      })
      return { state: { ...state, surfaces }, effects: [] }
    }
    case 'scm/init-set': {
      if (state.changes.busy !== null) return { state, effects: [] }
      const prompt = state.surfaces.prompt
      if (prompt?.kind !== 'scm' || prompt.value.kind !== 'init') {
        return { state, effects: [] }
      }
      const branch = event.patch.branch ?? prompt.value.branch
      const objectFormat = event.patch.objectFormat ?? prompt.value.objectFormat
      if (branch === prompt.value.branch && objectFormat === prompt.value.objectFormat) {
        return { state, effects: [] }
      }
      const surfaces = transitionSurfaces(state.surfaces, {
        type: 'update-prompt',
        prompt: {
          kind: 'scm',
          value: { ...prompt.value, branch, objectFormat },
          id: prompt.id,
        },
      })
      return { state: { ...state, surfaces }, effects: [] }
    }
    case 'scm/name-set': {
      if (state.changes.busy !== null) return { state, effects: [] }
      const prompt = state.surfaces.prompt
      if (
        prompt?.kind !== 'scm' ||
        (prompt.value.kind !== 'createBranchFrom' && prompt.value.kind !== 'renameBranch')
      ) {
        return { state, effects: [] }
      }
      if (prompt.value.name === event.name) return { state, effects: [] }
      const surfaces = transitionSurfaces(state.surfaces, {
        type: 'update-prompt',
        prompt: {
          kind: 'scm',
          value: { ...prompt.value, name: event.name },
          id: prompt.id,
        },
      })
      return { state: { ...state, surfaces }, effects: [] }
    }
    case 'scm/tag-set': {
      if (state.changes.busy !== null) return { state, effects: [] }
      const prompt = state.surfaces.prompt
      if (prompt?.kind !== 'scm' || prompt.value.kind !== 'deleteRemoteTag') {
        return { state, effects: [] }
      }
      if (prompt.value.tag === event.tag) return { state, effects: [] }
      const surfaces = transitionSurfaces(state.surfaces, {
        type: 'update-prompt',
        prompt: {
          kind: 'scm',
          value: { ...prompt.value, tag: event.tag },
          id: prompt.id,
        },
      })
      return { state: { ...state, surfaces }, effects: [] }
    }
    case 'scm/ref-set': {
      if (state.changes.busy !== null) return { state, effects: [] }
      const prompt = state.surfaces.prompt
      if (prompt?.kind !== 'scm' || prompt.value.kind !== 'checkoutRef') {
        return { state, effects: [] }
      }
      if (prompt.value.ref === event.ref) return { state, effects: [] }
      const surfaces = transitionSurfaces(state.surfaces, {
        type: 'update-prompt',
        prompt: {
          kind: 'scm',
          value: { ...prompt.value, ref: event.ref },
          id: prompt.id,
        },
      })
      return { state: { ...state, surfaces }, effects: [] }
    }
    case 'scm/close-requested': {
      if (state.changes.busy !== null) return { state, effects: [] }
      if (state.surfaces.prompt?.kind !== 'scm') return { state, effects: [] }
      const surfaces = transitionSurfaces(state.surfaces, {
        type: 'close-prompt',
        kind: 'scm',
      })
      if (surfaces === state.surfaces) return { state, effects: [] }
      return { state: { ...state, surfaces }, effects: [] }
    }
    case 'scm/submit-requested': {
      if (!canStartWrite(state)) return { state, effects: [] }
      const prompt = state.surfaces.prompt
      if (prompt?.kind !== 'scm') return { state, effects: [] }
      const dialog = prompt.value
      const scmPromptId = prompt.id
      if (dialog.kind === 'clone') {
        const url = dialog.url.trim()
        const path = dialog.path.trim()
        if (url === '' || path === '') return { state, effects: [] }
        return beginWrite(
          state,
          'clone',
          { kind: 'clone', url, path },
          {
            notice: { key: 'scm.cloneDone', params: { path } },
            branchRefresh: 'reset',
            scmPromptId,
          },
        )
      }
      if (dialog.kind === 'init') {
        const branch = dialog.branch.trim()
        if (branch === '') return { state, effects: [] }
        return beginWrite(
          state,
          'init',
          { kind: 'init', branch, objectFormat: dialog.objectFormat },
          {
            notice: { key: 'scm.initDone', params: { branch } },
            graph: true,
            refreshOnFailure: true,
            branchRefresh: 'reset',
            scmPromptId,
          },
        )
      }
      if (dialog.kind === 'checkoutRef') {
        const ref = dialog.ref.trim()
        if (ref === '') return { state, effects: [] }
        return beginWrite(
          state,
          'checkout-ref',
          { kind: 'checkout-ref', ref },
          {
            notice: { key: 'scm.checkoutDone', params: { name: ref } },
            graph: true,
            branchRefresh: 'reset',
            scmPromptId,
          },
        )
      }
      if (dialog.kind === 'createBranchFrom') {
        const name = dialog.name.trim()
        if (name === '') return { state, effects: [] }
        return beginWrite(
          state,
          'createBranchFrom',
          { kind: 'create-branch-from', source: dialog.source, name },
          {
            notice: { key: 'menu.branchCreated', params: { name } },
            graph: true,
            branchRefresh: 'reset',
            scmPromptId,
          },
        )
      }
      if (dialog.kind === 'renameBranch') {
        const name = dialog.name.trim()
        if (name === '') return { state, effects: [] }
        return beginWrite(
          state,
          'renameBranch',
          { kind: 'rename-branch', name },
          {
            notice: { key: 'scm.renamedBranch', params: { name } },
            graph: true,
            branchRefresh: 'reset',
            scmPromptId,
          },
        )
      }
      const tag = dialog.tag.trim()
      if (tag === '') return { state, effects: [] }
      return beginWrite(
        state,
        'deleteRemoteTag',
        { kind: 'delete-remote-tag', remote: dialog.remote, tag },
        {
          notice: {
            key: 'scm.deletedRemoteTag',
            params: { name: tag, remote: dialog.remote },
          },
          graph: true,
          branchRefresh: 'reset',
          scmPromptId,
        },
      )
    }
    case 'scm/command-requested': {
      return transitionScmCommand(state, event.command, core)
    }
  }
}
