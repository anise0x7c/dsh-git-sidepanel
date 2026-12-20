/**
 * Vocabulary of the panel's menu commands.
 *
 * A command declares what it needs, what it sends and what it reports; the
 * runner in `run.ts` owns the order every menu command follows — check the
 * guard, retire the surface, then act. The declarations stay free of React so
 * they can be unit-tested directly.
 */

import type { RepositoryCall, RepositoryStatus, SessionCall } from '../../types/domain.ts'
import type { LocaleBinder } from '../../types/dsh.ts'
import type { ConfirmState } from '../confirm.ts'
import type { Perform } from '../hooks/useChangeActions.ts'
import type { PanelRefs } from '../menu.ts'
import type { ScmDialogState } from '../scm-dialog.ts'

/** What one panel render offers a command. */
export interface CommandContext {
  /** Panel RPC caller. */
  readonly call: RepositoryCall
  /** Session-addressed RPC caller for clone, creation and discovery operations. */
  readonly sessionCall: SessionCall
  /** Locale binder. */
  readonly t: LocaleBinder
  /** Repository summary, or null outside a repository. */
  readonly repo: RepositoryStatus | null
  /** Shared panel refs; `busy` guards every command. */
  readonly refs: PanelRefs
}

/** Argument type of a command that takes none. */
// biome-ignore lint/suspicious/noConfusingVoidType: `void` keeps a no-argument command callable without one.
export type NoArgs = void

/** What the surface a command was invoked from adds to it. */
export interface CommandSurface {
  /** Retire this surface before the command starts. */
  readonly prepare: () => void
  /** Busy-locked action wrapper this surface runs its writes through. */
  readonly perform: Perform
  /** Open a confirmation; required by every `confirm` command. */
  readonly setConfirm?: (confirm: ConfirmState) => void
  /** Open a form; required by every `form` command. */
  readonly openForm?: (dialog: ScmDialogState) => void
}

/** Per-invocation additions a surface may make to one command. */
export interface CommandRunOptions {
  /** Guard this invocation uses instead of the command's declared one. */
  readonly guard?: CommandGuard
  /** Run a write without its success notice. */
  readonly silent?: boolean
  /** Extra work after the write resolves, before the status refresh. */
  readonly after?: (result: unknown) => void | Promise<void>
}

/** Why a command may not run right now. */
export type CommandGuard =
  /** Always allowed; the busy lock refuses the write itself. */
  | 'none'
  /** Nothing is running. */
  | 'idle'
  /** No repository contains the Session working directory. */
  | 'no-repository'
  /** A repository is open. */
  | 'repository'
  /** A repository whose current branch has a name. */
  | 'named'
  /** A repository with a usable current branch (not detached, not unborn). */
  | 'branch'
  /** A usable current branch that tracks an upstream. */
  | 'upstream'
  /** A repository whose HEAD commit exists. */
  | 'head'
  /** A repository with a HEAD commit, even on an unborn branch's parentless state. */
  | 'commit'
  /** A repository with a rebase in progress. */
  | 'rebase'

/** One Git write a menu command runs through the surface's busy lock. */
export interface WriteCommand<Args = void> {
  /** Discriminator of the command kinds. */
  readonly kind: 'write'
  /** What must hold before the command may start. */
  readonly guard: CommandGuard
  /** Operation name shown while the write runs. */
  readonly name: string
  /** Send the command's Host request. */
  readonly send: (call: RepositoryCall, args: Args, context: CommandContext) => Promise<unknown>
  /** Also refresh the commit graph. */
  readonly graph?: boolean
  /** Refresh the status silently after a failure. */
  readonly refreshOnFailure?: boolean
  /** Success notice shown after the write resolves. */
  readonly notice: (t: LocaleBinder, args: Args) => string
  /** Extra readiness check, evaluated before the surface retires. */
  readonly ready?: (context: CommandContext, args: Args) => boolean
}

/** One command that asks for a confirmation instead of running Git. */
export interface ConfirmCommand<Args = void> {
  /** Discriminator of the command kinds. */
  readonly kind: 'confirm'
  /** What must hold before the command may start. */
  readonly guard: CommandGuard
  /** The confirmation this command asks for. */
  readonly confirm: (context: CommandContext, args: Args) => ConfirmState
  /** Extra readiness check, evaluated before the surface retires. */
  readonly ready?: (context: CommandContext, args: Args) => boolean
}

/** One command that opens a form instead of running Git. */
export interface FormCommand<Args = void> {
  /** Discriminator of the command kinds. */
  readonly kind: 'form'
  /** What must hold before the command may start. */
  readonly guard: CommandGuard
  /** The form this command opens. */
  readonly form: (context: CommandContext, args: Args) => ScmDialogState
  /** Extra readiness check, evaluated before the surface retires. */
  readonly ready?: (context: CommandContext, args: Args) => boolean
}

/** One command whose work another hook already owns. */
export interface DelegateCommand<Args = void> {
  /** Discriminator of the command kinds. */
  readonly kind: 'delegate'
  /** What must hold before the command may start. */
  readonly guard: CommandGuard
  /** Run the borrowed work. */
  readonly run: (args: Args) => void
  /** Extra readiness check, evaluated before the surface retires. */
  readonly ready?: (context: CommandContext, args: Args) => boolean
}

/** Any command a menu row can invoke. */
export type PanelCommand<Args = void> =
  | WriteCommand<Args>
  | ConfirmCommand<Args>
  | FormCommand<Args>
  | DelegateCommand<Args>
