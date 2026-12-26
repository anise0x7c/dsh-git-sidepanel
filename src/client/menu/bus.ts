/**
 * Per-panel command bus: one shared subscription point for menu command dispatch.
 */

import type { ConflictResolution } from '../types/domain.ts'

/** Panel operation one command names; the dispatcher handles each value. */
export type PanelCommandType =
  | 'open'
  | 'stage'
  | 'unstage'
  | 'resolveConflict'
  | 'discard'
  | 'ignore'
  | 'stageSection'
  | 'unstageSection'
  | 'discardSection'
  | 'checkout'
  | 'checkoutDetached'
  | 'createBranch'
  | 'createTag'
  | 'deleteBranch'
  | 'viewCommit'
  | 'refresh'

/** One command envelope emitted by a context-menu action. */
export interface PanelCommand {
  /** Panel operation (`open`, `stage`, `discard`, `refresh`, ...). */
  readonly type: PanelCommandType
  /** Session the captured target belongs to. */
  readonly sessionId?: string
  /** Panel instance that captured the target; undefined when it had none. */
  readonly panelId?: string | undefined
  /** Canonical root of the selected repository the row belongs to. */
  readonly repoKey?: string
  /** Change group the operation applies to. */
  readonly section?: string
  /** One repository-relative path. */
  readonly path?: string
  /** Repository-relative paths. */
  readonly paths?: readonly string[]
  /** Explicit conflict resolution for a conflicted path. */
  readonly resolution?: ConflictResolution
  /** A single-entry discard needs one confirmation. */
  readonly single?: boolean
  /** Full commit id for checkout, reference creation or the details view. */
  readonly oid?: string
  /** Local branch for a checkout or deletion. */
  readonly branch?: string
}

/** Dispatch target for menu commands. */
export interface CommandBus {
  /**
   * Deliver one command envelope to every current listener.
   * @param command - envelope sent by a menu action.
   */
  emit(command: PanelCommand): void

  /**
   * Listen until the returned disposer runs.
   * @param listener - handler for emitted commands.
   * @returns unsubscribe.
   */
  subscribe(listener: (command: PanelCommand) => void): () => void
}

/**
 * Menu commands are emitted by the host's shared context-menu overlay,
 * outside this React tree, so actions only describe what to do. The mounted
 * panel executes them through its own confirmation, busy, failure, and
 * refresh paths, which keeps the two entry points identical.
 * @returns command bus for panel menu commands.
 */
export function createCommandBus(): CommandBus {
  const listeners = new Set<(command: PanelCommand) => void>()
  return {
    /**
     * Deliver one command envelope to the current listeners.
     * @param command - envelope sent by a menu action.
     */
    emit(command) {
      for (const listener of [...listeners]) {
        try {
          listener(command)
        } catch (error) {
          console.warn('[git-sidepanel] context menu command failed', error)
        }
      }
    },
    /**
     * Subscribe one panel command handler.
     * @param listener - handler for emitted commands.
     * @returns unsubscribe.
     */
    subscribe(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
  }
}
