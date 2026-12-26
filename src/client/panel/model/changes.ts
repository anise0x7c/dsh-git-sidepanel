/**
 * Change actions, prompts and confirmation transitions.
 */

import { isStaged } from '../../git/format.ts'
import { discardEntries, fileActionEntries } from '../change-confirm.ts'
import { commitAmends, commitSignsOff, commitStagesAll } from '../commit-mode.ts'
import { transitionSurfaces } from '../surfaces.ts'
import type { TransitionResult } from './effects.ts'
import type { PanelEvent } from './events.ts'
import { draftText, isSelectedRepository, setDraftText, targetRepository } from './helpers.ts'
import { prepareScmCommand } from './scm.ts'
import { canAcceptConfirm, canStartWrite } from './selectors.ts'
import type { CommitMenuDialog, PanelState } from './state.ts'
import { beginWrite } from './write.ts'

type ChangesEvent = Extract<
  PanelEvent,
  {
    type:
      | 'changes/message-set'
      | 'changes/failure-set'
      | 'changes/confirm-requested'
      | 'changes/reference-requested'
      | 'changes/reference-field-set'
      | 'changes/reference-close-requested'
      | 'changes/reference-submit-requested'
      | 'changes/checkout-detached-requested'
      | 'changes/show-output-requested'
      | 'changes/stage-requested'
      | 'changes/unstage-requested'
      | 'changes/resolve-conflict-requested'
      | 'changes/ignore-requested'
      | 'changes/commit-requested'
      | 'changes/confirm-accepted'
  }
>

/**
 * Apply one change-action or prompt event.
 */
export function transitionChanges(state: PanelState, event: ChangesEvent): TransitionResult {
  switch (event.type) {
    case 'changes/message-set': {
      if (event.repoKey !== undefined && !isSelectedRepository(state, event.repoKey)) {
        return { state, effects: [] }
      }
      const next = setDraftText(state, event.text, event.repoKey)
      return next === state ? { state, effects: [] } : { state: next, effects: [] }
    }
    case 'changes/failure-set': {
      if (state.changes.actionFailure === event.failure) return { state, effects: [] }
      return {
        state: {
          ...state,
          changes: { ...state.changes, actionFailure: event.failure },
        },
        effects: [],
      }
    }
    case 'changes/confirm-requested': {
      if (state.changes.busy !== null) return { state, effects: [] }
      if (event.confirm === null) {
        const surfaces = transitionSurfaces(state.surfaces, {
          type: 'close-prompt',
          kind: 'confirm',
        })
        if (surfaces === state.surfaces) return { state, effects: [] }
        return { state: { ...state, surfaces }, effects: [] }
      }
      const surfaces = transitionSurfaces(state.surfaces, {
        type: 'open-prompt',
        prompt: { kind: 'confirm', value: event.confirm },
      })
      const changes =
        state.changes.actionFailure === null
          ? state.changes
          : { ...state.changes, actionFailure: null }
      return { state: { ...state, surfaces, changes }, effects: [] }
    }
    case 'changes/reference-requested': {
      if (state.changes.busy !== null) return { state, effects: [] }
      const surfaces = transitionSurfaces(state.surfaces, {
        type: 'open-prompt',
        prompt: { kind: 'reference', value: event.prompt },
      })
      const changes =
        state.changes.actionFailure === null
          ? state.changes
          : { ...state.changes, actionFailure: null }
      return { state: { ...state, surfaces, changes }, effects: [] }
    }
    case 'changes/reference-field-set': {
      if (state.changes.busy !== null) return { state, effects: [] }
      const prompt = state.surfaces.prompt
      if (prompt?.kind !== 'reference') return { state, effects: [] }
      const dialog = prompt.value.dialog
      let nextDialog: CommitMenuDialog
      if (event.field === 'name') {
        if (dialog.kind === 'deleteBranch' || dialog.name === event.value) {
          return { state, effects: [] }
        }
        nextDialog = { ...dialog, name: event.value }
      } else {
        if (dialog.kind !== 'createTag' || dialog.message === event.value) {
          return { state, effects: [] }
        }
        nextDialog = { ...dialog, message: event.value }
      }
      const surfaces = transitionSurfaces(state.surfaces, {
        type: 'update-prompt',
        prompt: { kind: 'reference', value: { ...prompt.value, dialog: nextDialog } },
      })
      return { state: { ...state, surfaces }, effects: [] }
    }
    case 'changes/reference-close-requested': {
      if (state.changes.busy !== null) return { state, effects: [] }
      if (state.surfaces.prompt?.kind !== 'reference') return { state, effects: [] }
      const surfaces = transitionSurfaces(state.surfaces, {
        type: 'close-prompt',
        kind: 'reference',
      })
      return { state: { ...state, surfaces }, effects: [] }
    }
    case 'changes/reference-submit-requested': {
      if (!canStartWrite(state)) return { state, effects: [] }
      const prompt = state.surfaces.prompt
      if (prompt?.kind !== 'reference') return { state, effects: [] }
      const dialog = prompt.value.dialog
      const referencePromptId = prompt.value.id
      if (dialog.kind === 'deleteBranch') {
        if (dialog.branch === '') return { state, effects: [] }
        return beginWrite(
          state,
          'deleteBranch',
          { kind: 'delete-branch', branch: dialog.branch },
          {
            notice: { key: 'menu.branchDeleted', params: { name: dialog.branch } },
            graph: true,
            branchRefresh: 'reset',
            referencePromptId,
          },
        )
      }
      const name = dialog.name.trim()
      if (name === '') return { state, effects: [] }
      if (dialog.kind === 'createBranch') {
        return beginWrite(
          state,
          'createBranch',
          { kind: 'create-branch', oid: dialog.oid, name },
          {
            notice: { key: 'menu.branchCreated', params: { name } },
            graph: true,
            branchRefresh: 'reset',
            referencePromptId,
          },
        )
      }
      const message = dialog.message.trim()
      return beginWrite(
        state,
        'createTag',
        { kind: 'create-tag', oid: dialog.oid, name, message },
        {
          notice: { key: 'menu.tagCreated', params: { name } },
          graph: true,
          branchRefresh: 'reset',
          referencePromptId,
        },
      )
    }
    case 'changes/checkout-detached-requested': {
      if (!canStartWrite(state)) return { state, effects: [] }
      if (event.oid === '') return { state, effects: [] }
      return beginWrite(
        state,
        'checkout',
        { kind: 'checkout-detached', oid: event.oid },
        {
          notice: { key: 'menu.detached' },
          graph: true,
          branchRefresh: 'reset',
        },
      )
    }
    case 'changes/show-output-requested': {
      const surfaces = transitionSurfaces(state.surfaces, { type: 'show-output' })
      const changes =
        state.changes.actionFailure === null
          ? state.changes
          : { ...state.changes, actionFailure: null }
      if (surfaces === state.surfaces && changes === state.changes) {
        return { state, effects: [] }
      }
      return { state: { ...state, surfaces, changes }, effects: [] }
    }
    case 'changes/stage-requested': {
      return beginWrite(
        state,
        'stage',
        {
          kind: 'stage',
          entries: fileActionEntries(event.entries),
        },
        event.repoKey === undefined ? {} : { repoKey: event.repoKey },
      )
    }
    case 'changes/unstage-requested': {
      return beginWrite(
        state,
        'unstage',
        {
          kind: 'unstage',
          entries: fileActionEntries(event.entries),
        },
        event.repoKey === undefined ? {} : { repoKey: event.repoKey },
      )
    }
    case 'changes/resolve-conflict-requested': {
      if (event.path === '') return { state, effects: [] }
      const noticeKey =
        event.resolution === 'ours'
          ? 'conflict.resolvedOurs'
          : event.resolution === 'theirs'
            ? 'conflict.resolvedTheirs'
            : 'conflict.resolvedWorktree'
      return beginWrite(
        state,
        'resolveConflict',
        {
          kind: 'resolve-conflict',
          path: event.path,
          resolution: event.resolution,
        },
        {
          notice: { key: noticeKey },
          ...(event.repoKey === undefined ? {} : { repoKey: event.repoKey }),
        },
      )
    }
    case 'changes/ignore-requested': {
      const untracked = event.untracked === true
      return beginWrite(
        state,
        'ignore',
        { kind: 'ignore', path: event.path },
        {
          notice: {
            key: untracked ? 'menu.ignored' : 'menu.ignoredTracked',
            params: { path: event.path },
          },
          ...(event.repoKey === undefined ? {} : { repoKey: event.repoKey }),
        },
      )
    }
    case 'changes/commit-requested': {
      if (!canStartWrite(state)) return { state, effects: [] }
      const target = targetRepository(state, event.repoKey)
      if (target === null) return { state, effects: [] }
      const mode = event.mode
      const message = draftText(state, target.key)
      if (message.trim() === '') return { state, effects: [] }
      const prepared = prepareScmCommand(state)
      const ready: PanelState =
        prepared.changes.actionFailure === null
          ? prepared
          : { ...prepared, changes: { ...prepared.changes, actionFailure: null } }
      const smart = mode === 'commit' || mode === 'commit-push' || mode === 'commit-sync'
      const files = target.status?.files ?? []
      const merging = target.status?.repo.state === 'merge'
      const targetOption = target.key === state.repository.key ? {} : { repoKey: target.key }
      if (smart && !merging && files.filter(isStaged).length === 0) {
        if (files.length === 0) {
          return {
            state: {
              ...ready,
              changes: {
                ...ready.changes,
                actionFailure: {
                  code: 'nothing-staged',
                  message: event.nothingMessage ?? '',
                },
              },
            },
            effects: [],
          }
        }
        const surfaces = transitionSurfaces(ready.surfaces, {
          type: 'open-prompt',
          prompt: {
            kind: 'confirm',
            value: { kind: 'commitAll', mode, ...targetOption },
          },
        })
        const changes =
          ready.changes.actionFailure === null
            ? ready.changes
            : { ...ready.changes, actionFailure: null }
        return { state: { ...ready, surfaces, changes }, effects: [] }
      }
      return beginWrite(
        ready,
        mode,
        {
          kind: 'commit',
          mode,
          message,
          stageAll: commitStagesAll(mode),
          amend: commitAmends(mode),
          signoff: commitSignsOff(mode),
        },
        { graph: true, ...targetOption },
      )
    }
    case 'changes/confirm-accepted': {
      if (!canAcceptConfirm(state)) return { state, effects: [] }
      const prompt = state.surfaces.prompt
      if (prompt?.kind !== 'confirm') return { state, effects: [] }
      const current = prompt.value
      const surfaces = transitionSurfaces(state.surfaces, {
        type: 'close-prompt',
        kind: 'confirm',
      })
      const closed: PanelState = { ...state, surfaces }
      if (current.kind === 'commitAll') {
        const targetKey = current.repoKey ?? state.repository.key
        const message = draftText(closed, targetKey)
        if (message.trim() === '') return { state: closed, effects: [] }
        const mode = current.mode
        const targetOption =
          targetKey === null || targetKey === state.repository.key ? {} : { repoKey: targetKey }
        return beginWrite(
          closed,
          mode,
          {
            kind: 'commit',
            mode,
            message,
            stageAll: true,
            amend: commitAmends(mode),
            signoff: commitSignsOff(mode),
          },
          { graph: true, ...targetOption },
        )
      }
      if (current.kind === 'abortMerge') {
        const targetOption =
          current.repoKey === undefined || current.repoKey === state.repository.key
            ? {}
            : { repoKey: current.repoKey }
        return beginWrite(
          closed,
          'merge-abort',
          { kind: 'merge-abort' },
          {
            notice: { key: 'commit.abortMergeDone' },
            graph: true,
            ...targetOption,
          },
        )
      }
      if (current.kind === 'discard') {
        const targetOption =
          current.repoKey === undefined || current.repoKey === state.repository.key
            ? {}
            : { repoKey: current.repoKey }
        return beginWrite(
          closed,
          'discard',
          {
            kind: 'discard',
            side: 'worktree',
            entries: discardEntries([current.entry]),
          },
          { refreshOnFailure: true, ...targetOption },
        )
      }
      if (current.kind === 'discardAll') {
        const targetOption =
          current.repoKey === undefined || current.repoKey === state.repository.key
            ? {}
            : { repoKey: current.repoKey }
        return beginWrite(
          closed,
          'discard',
          {
            kind: 'discard',
            side: 'worktree',
            entries: discardEntries(current.entries),
          },
          { refreshOnFailure: true, ...targetOption },
        )
      }
      if (current.kind === 'undoCommit') {
        return beginWrite(
          closed,
          'undo-commit',
          { kind: 'undo-commit' },
          {
            notice: { key: 'commit.undoDone' },
            graph: true,
          },
        )
      }
      if (current.kind === 'dropStash') {
        return beginWrite(
          closed,
          'stash-drop',
          { kind: 'stash-drop', ref: current.ref },
          { notice: { key: 'stash.dropped', params: { ref: current.ref } } },
        )
      }
      if (current.kind === 'dropAllStashes') {
        return beginWrite(
          closed,
          'stash-drop-all',
          { kind: 'stash-drop-all' },
          {
            notice: { key: 'stash.droppedAll' },
          },
        )
      }
      if (current.kind === 'deleteTag') {
        return beginWrite(
          closed,
          'delete-tag',
          { kind: 'delete-tag', tag: current.tag },
          { notice: { key: 'scm.deletedTag', params: { name: current.tag } }, graph: true },
        )
      }
      return beginWrite(
        closed,
        'delete-remote-branch',
        {
          kind: 'delete-remote-branch',
          remote: current.remote,
          branch: current.branch,
        },
        {
          notice: {
            key: 'scm.deletedRemoteBranch',
            params: { remote: current.remote, branch: current.branch },
          },
          graph: true,
        },
      )
    }
  }
}
