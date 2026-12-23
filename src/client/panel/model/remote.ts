/**
 * Remote list, form and remote-command transitions.
 */

import { REMOTE_NOTICE_KEYS } from '../commands/remote.ts'
import type { RemoteDialogState } from '../remote-dialog.ts'
import { transitionSurfaces } from '../surfaces.ts'
import type { TransitionResult } from './effects.ts'
import type { PanelEvent, RemoteCommandRequestedEvent } from './events.ts'
import { canStartWrite, selectCurrentRepo } from './selectors.ts'
import type {
  NoticeSpec,
  PanelState,
  PanelSurfaceState,
  RemoteBranchSnapshot,
  RemoteSlice,
  WriteCommand,
} from './state.ts'
import { beginWrite } from './write.ts'

/** Branch snapshot of the latest repository summary. */
export function remoteBranchSnapshot(state: PanelState): RemoteBranchSnapshot {
  const repo = selectCurrentRepo(state)
  return {
    branch: repo === null ? null : repo.branch,
    headOid: repo === null ? null : repo.headOid,
    upstream: repo === null ? null : repo.upstream,
  }
}

/** Whether a publish selection still names the same branch and HEAD. */
export function sameRemoteBranch(left: RemoteBranchSnapshot, right: RemoteBranchSnapshot): boolean {
  return (
    left.branch === right.branch &&
    left.headOid === right.headOid &&
    left.upstream === right.upstream
  )
}

/** Open one remote form over the current surfaces. */
export function openRemotePrompt(
  surfaces: PanelSurfaceState,
  dialog: RemoteDialogState,
  id: symbol,
): PanelSurfaceState {
  return transitionSurfaces(surfaces, {
    type: 'open-prompt',
    prompt: { kind: 'remote', value: dialog, id },
  })
}

/** Whether the current branch can run a remote branch command. */
export function remoteCommandGuard(state: PanelState, event: RemoteCommandRequestedEvent): boolean {
  const repo = selectCurrentRepo(state)
  if (repo === null) return false
  const command = event.command
  if (command === 'fetch' || command === 'fetch-prune' || command === 'fetch-all') return true
  if (command === 'push-tags') return true
  if (repo.detached === true || repo.unborn === true) return false
  if (command === 'pull-from' || command === 'push-to') {
    if (event.remote === undefined || event.remote === '') return false
    if (command === 'pull-from' && (event.branch === undefined || event.branch === '')) {
      return false
    }
    return true
  }
  return repo.upstream !== null && repo.upstream !== undefined
}

/** Whether the panel may start a remote write or prompt request. */
export function remoteRepositoryReady(state: PanelState): boolean {
  return (
    state.repository.key !== null &&
    state.repository.repoId !== null &&
    selectCurrentRepo(state) !== null
  )
}

/** The command and notice one remote branch command runs. */
export function remoteCommandSpec(event: RemoteCommandRequestedEvent): {
  readonly name: string
  readonly command: WriteCommand
  readonly notice: NoticeSpec
} {
  const command = event.command
  if (command === 'fetch') {
    return {
      name: 'fetch',
      command: { kind: 'fetch-all-prune' },
      notice: { key: REMOTE_NOTICE_KEYS.fetch },
    }
  }
  if (command === 'fetch-prune') {
    return {
      name: 'fetch-prune',
      command: { kind: 'fetch-prune' },
      notice: { key: REMOTE_NOTICE_KEYS.fetchPrune },
    }
  }
  if (command === 'fetch-all') {
    return {
      name: 'fetch-all',
      command: { kind: 'fetch-all' },
      notice: { key: REMOTE_NOTICE_KEYS.fetchAll },
    }
  }
  if (command === 'pull') {
    return {
      name: 'pull',
      command: { kind: 'pull', rebase: false },
      notice: { key: REMOTE_NOTICE_KEYS.pull },
    }
  }
  if (command === 'pull-rebase') {
    return {
      name: 'pull',
      command: { kind: 'pull', rebase: true },
      notice: { key: REMOTE_NOTICE_KEYS.pullRebase },
    }
  }
  if (command === 'push') {
    return {
      name: 'push',
      command: { kind: 'push' },
      notice: { key: REMOTE_NOTICE_KEYS.push },
    }
  }
  if (command === 'sync') {
    return {
      name: 'sync',
      command: { kind: 'sync' },
      notice: { key: REMOTE_NOTICE_KEYS.sync },
    }
  }
  if (command === 'pull-from') {
    const remote = event.remote ?? ''
    const branch = event.branch ?? ''
    const name = event.name ?? `${remote}/${branch}`
    return {
      name: 'pull-from',
      command: { kind: 'pull-from', remote, branch },
      notice: { key: REMOTE_NOTICE_KEYS.pullFrom, params: { ref: name } },
    }
  }
  if (command === 'push-to') {
    const remote = event.remote ?? ''
    return {
      name: 'push-to',
      command: { kind: 'push-to', remote },
      notice: { key: REMOTE_NOTICE_KEYS.pushTo, params: { remote } },
    }
  }
  return {
    name: 'push-tags',
    command: { kind: 'push-tags' },
    notice: { key: REMOTE_NOTICE_KEYS.pushTags },
  }
}

type RemoteEvent = Extract<PanelEvent, { type: `remote/${string}` }>

/**
 * Apply one remote-list, remote-form or remote-command event.
 */
export function transitionRemote(state: PanelState, event: RemoteEvent): TransitionResult {
  switch (event.type) {
    case 'remote/read-requested': {
      const key = state.repository.key
      const repoId = state.repository.repoId
      if (key === null || repoId === null) return { state, effects: [] }
      return {
        state,
        effects: [
          {
            type: 'read-remotes',
            scope: {
              repoKey: key,
              repoId,
              epoch: state.repository.epoch,
              operationId: null,
            },
            mode: 'fresh',
          },
        ],
      }
    }
    case 'remote/load-started': {
      if (state.repository.key !== event.repoKey || state.repository.epoch !== event.epoch) {
        return { state, effects: [] }
      }
      return {
        state: {
          ...state,
          remote: {
            ...state.remote,
            requestId: state.remote.requestId + 1,
            loading: true,
            failure: null,
            generation: event.epoch,
          },
        },
        effects: [],
      }
    }
    case 'remote/loaded': {
      if (
        state.repository.key !== event.repoKey ||
        state.repository.epoch !== event.epoch ||
        state.remote.generation !== event.epoch ||
        state.remote.requestId !== event.requestId
      ) {
        return { state, effects: [] }
      }
      const remotes = Array.isArray(event.remotes) ? event.remotes : []
      const nextRemote: RemoteSlice = {
        ...state.remote,
        remotes,
        loading: false,
        failure: null,
        generation: event.epoch,
      }
      const pending = state.remote.pending
      if (pending === null) {
        return { state: { ...state, remote: nextRemote }, effects: [] }
      }
      const token = pending.token
      const clearedRemote: RemoteSlice = { ...nextRemote, pending: null }
      if (state.surfaces.remoteIntent !== token) {
        return { state: { ...state, remote: clearedRemote }, effects: [] }
      }
      const finishedSurfaces = transitionSurfaces(state.surfaces, {
        type: 'finish-remote',
        intent: token,
      })
      const atRest: PanelState = {
        ...state,
        surfaces: finishedSurfaces,
        changes:
          state.changes.actionFailure === null
            ? state.changes
            : { ...state.changes, actionFailure: null },
        remote: clearedRemote,
      }
      if (pending.kind === 'publish') {
        if (remotes.length === 0) {
          return {
            state: {
              ...atRest,
              changes: { ...atRest.changes, actionFailure: { code: 'no-remotes' } },
            },
            effects: [],
          }
        }
        const only = remotes[0]
        if (remotes.length === 1 && only !== undefined) {
          const repo = selectCurrentRepo(state)
          const safe =
            canStartWrite(state) &&
            repo !== null &&
            repo.detached !== true &&
            repo.unborn !== true &&
            sameRemoteBranch(
              pending.branch ?? remoteBranchSnapshot(state),
              remoteBranchSnapshot(state),
            )
          if (!safe) return { state: atRest, effects: [] }
          return beginWrite(
            atRest,
            'publish',
            { kind: 'publish', remote: only.name },
            {
              notice: { key: REMOTE_NOTICE_KEYS.publish },
              graph: true,
              refreshOnFailure: true,
            },
          )
        }
        const repo = selectCurrentRepo(state)
        const safe =
          canStartWrite(state) && repo !== null && repo.detached !== true && repo.unborn !== true
        if (!safe) return { state: atRest, effects: [] }
        const first = remotes[0]
        if (first === undefined) return { state: atRest, effects: [] }
        const preferred = remotes.find((remote) => remote.name === 'origin')?.name ?? first.name
        const surfaces = openRemotePrompt(
          finishedSurfaces,
          { kind: 'publish', name: preferred, url: '' },
          Symbol('remote prompt'),
        )
        return { state: { ...atRest, surfaces }, effects: [] }
      }
      const first = remotes[0]
      if (first === undefined) {
        return {
          state: {
            ...atRest,
            changes: { ...atRest.changes, actionFailure: { code: 'no-remotes' } },
          },
          effects: [],
        }
      }
      if (!canStartWrite(state)) return { state: atRest, effects: [] }
      const surfaces = openRemotePrompt(
        finishedSurfaces,
        { kind: 'remove', name: first.name, url: '' },
        Symbol('remote prompt'),
      )
      return { state: { ...atRest, surfaces }, effects: [] }
    }
    case 'remote/load-failed': {
      if (
        state.repository.key !== event.repoKey ||
        state.repository.epoch !== event.epoch ||
        state.remote.generation !== event.epoch ||
        state.remote.requestId !== event.requestId
      ) {
        return { state, effects: [] }
      }
      const nextRemote: RemoteSlice = {
        ...state.remote,
        loading: false,
        failure: event.failure,
        generation: event.epoch,
      }
      const pending = state.remote.pending
      if (pending === null) {
        return { state: { ...state, remote: nextRemote }, effects: [] }
      }
      const clearedRemote: RemoteSlice = { ...nextRemote, pending: null }
      if (state.surfaces.remoteIntent !== pending.token) {
        return { state: { ...state, remote: clearedRemote }, effects: [] }
      }
      return {
        state: {
          ...state,
          surfaces: transitionSurfaces(state.surfaces, {
            type: 'finish-remote',
            intent: pending.token,
          }),
          changes: { ...state.changes, actionFailure: event.failure },
          remote: clearedRemote,
        },
        effects: [],
      }
    }
    case 'remote/load-finished': {
      if (
        state.repository.key !== event.repoKey ||
        state.repository.epoch !== event.epoch ||
        state.remote.generation !== event.epoch ||
        state.remote.requestId !== event.requestId
      ) {
        return { state, effects: [] }
      }
      const nextRemote: RemoteSlice = {
        ...state.remote,
        loading: false,
      }
      const pending = state.remote.pending
      if (pending === null) {
        return { state: { ...state, remote: nextRemote }, effects: [] }
      }
      const clearedRemote: RemoteSlice = { ...nextRemote, pending: null }
      if (state.surfaces.remoteIntent !== pending.token) {
        return { state: { ...state, remote: clearedRemote }, effects: [] }
      }
      return {
        state: {
          ...state,
          surfaces: transitionSurfaces(state.surfaces, {
            type: 'finish-remote',
            intent: pending.token,
          }),
          changes: { ...state.changes, actionFailure: { code: 'remotes' } },
          remote: clearedRemote,
        },
        effects: [],
      }
    }
    case 'remote/field-set': {
      if (state.changes.busy !== null) return { state, effects: [] }
      const prompt = state.surfaces.prompt
      if (prompt?.kind !== 'remote') return { state, effects: [] }
      if (prompt.value[event.field] === event.value) return { state, effects: [] }
      const surfaces = transitionSurfaces(state.surfaces, {
        type: 'update-prompt',
        prompt: {
          kind: 'remote',
          value: { ...prompt.value, [event.field]: event.value },
          id: prompt.id,
        },
      })
      return { state: { ...state, surfaces }, effects: [] }
    }
    case 'remote/add-requested': {
      if (state.changes.busy !== null || !remoteRepositoryReady(state)) {
        return { state, effects: [] }
      }
      const surfaces = openRemotePrompt(
        state.surfaces,
        { kind: 'add', name: '', url: '' },
        Symbol('remote prompt'),
      )
      const changes =
        state.changes.actionFailure === null
          ? state.changes
          : { ...state.changes, actionFailure: null }
      return { state: { ...state, surfaces, changes }, effects: [] }
    }
    case 'remote/remove-requested': {
      if (state.changes.busy !== null || !remoteRepositoryReady(state)) {
        return { state, effects: [] }
      }
      const key = state.repository.key
      const repoId = state.repository.repoId
      if (key === null || repoId === null) return { state, effects: [] }
      const token = Symbol('remote intent')
      const surfaces = transitionSurfaces(state.surfaces, {
        type: 'start-remote',
        intent: token,
      })
      const changes =
        state.changes.actionFailure === null
          ? state.changes
          : { ...state.changes, actionFailure: null }
      return {
        state: {
          ...state,
          surfaces,
          changes,
          remote: {
            ...state.remote,
            pending: { token, kind: 'remove', branch: null },
          },
        },
        effects: [
          {
            type: 'read-remotes',
            scope: {
              repoKey: key,
              repoId,
              epoch: state.repository.epoch,
              operationId: null,
            },
            mode: 'fresh',
          },
        ],
      }
    }
    case 'remote/publish-requested': {
      if (state.changes.busy !== null || !remoteRepositoryReady(state)) {
        return { state, effects: [] }
      }
      const repo = selectCurrentRepo(state)
      if (repo === null || repo.detached === true || repo.unborn === true) {
        return { state, effects: [] }
      }
      const key = state.repository.key
      const repoId = state.repository.repoId
      if (key === null || repoId === null) return { state, effects: [] }
      const epoch = state.repository.epoch
      const cached = state.remote.generation === epoch ? state.remote.remotes : null
      const prepared = transitionSurfaces(state.surfaces, { type: 'prepare-command' })
      const changes =
        state.changes.actionFailure === null
          ? state.changes
          : { ...state.changes, actionFailure: null }
      if (cached === null) {
        const token = Symbol('remote intent')
        const surfaces = transitionSurfaces(state.surfaces, {
          type: 'start-remote',
          intent: token,
        })
        return {
          state: {
            ...state,
            surfaces,
            changes,
            remote: {
              ...state.remote,
              pending: {
                token,
                kind: 'publish',
                branch: remoteBranchSnapshot(state),
              },
            },
          },
          effects: [
            {
              type: 'read-remotes',
              scope: { repoKey: key, repoId, epoch, operationId: null },
              mode: 'fresh',
            },
          ],
        }
      }
      if (cached.length === 0) {
        return {
          state: {
            ...state,
            surfaces: prepared,
            changes: { ...changes, actionFailure: { code: 'no-remotes' } },
          },
          effects: [],
        }
      }
      const only = cached[0]
      if (cached.length === 1 && only !== undefined) {
        return beginWrite(
          { ...state, surfaces: prepared, changes },
          'publish',
          { kind: 'publish', remote: only.name },
          {
            notice: { key: REMOTE_NOTICE_KEYS.publish },
            graph: true,
            refreshOnFailure: true,
          },
        )
      }
      const first = cached[0]
      if (first === undefined) return { state, effects: [] }
      const preferred = cached.find((remote) => remote.name === 'origin')?.name ?? first.name
      const surfaces = openRemotePrompt(
        prepared,
        { kind: 'publish', name: preferred, url: '' },
        Symbol('remote prompt'),
      )
      return {
        state: { ...state, surfaces, changes },
        effects: [],
      }
    }
    case 'remote/close-requested': {
      if (state.changes.busy !== null) return { state, effects: [] }
      if (state.surfaces.prompt?.kind !== 'remote') return { state, effects: [] }
      const surfaces = transitionSurfaces(state.surfaces, {
        type: 'close-prompt',
        kind: 'remote',
      })
      return { state: { ...state, surfaces }, effects: [] }
    }
    case 'remote/submit-requested': {
      if (!canStartWrite(state)) return { state, effects: [] }
      const prompt = state.surfaces.prompt
      if (prompt?.kind !== 'remote') return { state, effects: [] }
      const dialog = prompt.value
      const remotePromptId = prompt.id
      if (dialog.kind === 'publish') {
        if (dialog.name === '') return { state, effects: [] }
        return beginWrite(
          state,
          'publish',
          { kind: 'publish', remote: dialog.name },
          {
            notice: { key: REMOTE_NOTICE_KEYS.publish },
            graph: true,
            refreshOnFailure: true,
            remotePromptId,
          },
        )
      }
      if (dialog.kind === 'add') {
        const name = dialog.name.trim()
        const url = dialog.url.trim()
        if (name === '' || url === '') return { state, effects: [] }
        return beginWrite(
          state,
          'add-remote',
          { kind: 'add-remote', name, url },
          {
            notice: { key: REMOTE_NOTICE_KEYS.addRemote, params: { name } },
            graph: true,
            refreshOnFailure: true,
            remotePromptId,
          },
        )
      }
      if (dialog.name === '') return { state, effects: [] }
      return beginWrite(
        state,
        'remove-remote',
        { kind: 'remove-remote', name: dialog.name },
        {
          notice: {
            key: REMOTE_NOTICE_KEYS.removeRemote,
            params: { name: dialog.name },
          },
          graph: true,
          refreshOnFailure: true,
          remotePromptId,
        },
      )
    }
    case 'remote/command-requested': {
      if (!canStartWrite(state) || !remoteCommandGuard(state, event)) {
        return { state, effects: [] }
      }
      const surfaces = transitionSurfaces(state.surfaces, { type: 'prepare-command' })
      const spec = remoteCommandSpec(event)
      const prepared: PanelState = {
        ...state,
        surfaces,
        changes:
          state.changes.actionFailure === null
            ? state.changes
            : { ...state.changes, actionFailure: null },
      }
      return beginWrite(prepared, spec.name, spec.command, {
        notice: spec.notice,
        graph: true,
        refreshOnFailure: true,
        branchRefresh: 'reset',
      })
    }
  }
}
