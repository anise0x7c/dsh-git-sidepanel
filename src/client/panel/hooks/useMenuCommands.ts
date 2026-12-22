/**
 * Menu commands emitted by the host overlay: the shared command-bus
 * subscription, the per-panel ownership guards, the stale/busy host feedback
 * and the dispatch into the same change actions the inline controls use.
 */

import type { MutableRefObject } from 'react'
import { useEffect, useLayoutEffect, useRef } from 'react'
import type { CommandBus } from '../../menu/bus.ts'
import type { MenuCommandOptions } from '../commands/menu-dispatch.ts'
import { dispatchMenuCommand } from '../commands/menu-dispatch.ts'

export type { MenuCommandOptions } from '../commands/menu-dispatch.ts'

/**
 * Subscribe this panel to the shared command bus once. The hook records the
 * options of every committed render in a layout effect, so a command always
 * dispatches against fresh state even though the subscription itself never
 * moves and a render React discards never publishes its options.
 * @param commands - plugin-owned command bus to subscribe to.
 * @param options - command options of this render; omit to fill the returned ref
 *   from the caller as before.
 * @returns options ref holding the latest committed options.
 */
export function useMenuCommands(
  commands: CommandBus,
  options?: MenuCommandOptions,
): MutableRefObject<MenuCommandOptions | null> {
  const optionsRef = useRef<MenuCommandOptions | null>(options ?? null)
  useLayoutEffect(() => {
    if (options !== undefined) optionsRef.current = options
  }, [options])
  useEffect(
    () =>
      commands.subscribe((command) => {
        const current = optionsRef.current
        if (current !== null) dispatchMenuCommand(current, command)
      }),
    [commands],
  )
  return optionsRef
}
