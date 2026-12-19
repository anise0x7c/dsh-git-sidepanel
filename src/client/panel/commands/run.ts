/**
 * The one order every menu command follows: check the guard, retire the
 * surface the row belongs to, then act. A write runs through the surface's
 * busy lock, a confirmation and a form only ask the panel to open them, and a
 * delegate hands the work to the hook that already owns it.
 */

import type { PerformOptions } from '../hooks/useChangeActions.ts'
import type {
  CommandContext,
  CommandGuard,
  CommandRunOptions,
  CommandSurface,
  DelegateCommand,
  PanelCommand,
} from './context.ts'
import { allows } from './predicates.ts'

/**
 * Run one menu command.
 * @param command - the command's declaration.
 * @param context - what this panel render offers.
 * @param surface - what the invoking surface adds.
 * @param args - the command's argument.
 * @param options - per-invocation additions, such as a silent write.
 */
export function runCommand<Args>(
  command: PanelCommand<Args>,
  context: CommandContext,
  surface: CommandSurface,
  args: Args,
  options: CommandRunOptions = {},
): void {
  if (!allows(options.guard ?? command.guard, context)) return
  if (command.ready !== undefined && !command.ready(context, args)) return
  surface.prepare()
  if (command.kind === 'write') {
    void surface.perform(command.name, () => command.send(context.call, args, context), {
      ...(options.silent === true ? {} : { notice: command.notice(context.t, args) }),
      ...(command.graph === true ? { graph: true } : {}),
      ...(command.refreshOnFailure === true ? { refreshOnFailure: true } : {}),
      ...(options.after === undefined ? {} : { after: options.after }),
    } satisfies PerformOptions<unknown>)
    return
  }
  if (command.kind === 'confirm') {
    const open = surface.setConfirm
    if (open === undefined) throw new Error('this surface cannot open a confirmation')
    open(command.confirm(context, args))
    return
  }
  if (command.kind === 'form') {
    const open = surface.openForm
    if (open === undefined) throw new Error('this surface cannot open a form')
    open(command.form(context, args))
    return
  }
  command.run(args)
}

/**
 * Declare a command whose work another hook already owns, so it still follows
 * the shared guard-and-retire order.
 * @param guard - what the command needs.
 * @param run - the borrowed work.
 * @returns the delegate declaration.
 */
export function delegate<Args>(
  guard: CommandGuard,
  run: (args: Args) => void,
): DelegateCommand<Args> {
  return { kind: 'delegate', guard, run }
}
