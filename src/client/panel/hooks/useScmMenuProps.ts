/**
 * Derive the Source Control menu row props for one panel render from narrow
 * store selectors and the menu's feature bindings. Pure display derivation:
 * the menu lists, form, commands and repository rows stay owned by their
 * singleton bindings.
 */

import type { LocaleBinder } from '../../types/dsh.ts'
import { usePanelChangeViewBinding, usePanelScmBinding } from '../panel-feature-context.tsx'
import { selectBusyName, selectCurrentRepo, selectMessage } from '../panel-model.ts'
import { usePanelSelector, usePanelStoreContext } from '../panel-store-context.tsx'
import type { ScmMenuRowsProps } from '../views/scm-menu-types.ts'
import { useRepositoryViewData } from './useRepositoryView.ts'

/**
 * Compose the menu row props shown by the Workspace toolbar and repository row.
 * @param t - locale binder.
 * @returns the props the Source Control menu rows render with.
 */
export function useScmMenuProps(t: LocaleBinder): ScmMenuRowsProps {
  const scm = usePanelScmBinding()
  const changeView = usePanelChangeViewBinding()
  const store = usePanelStoreContext()
  const busy = usePanelSelector(selectBusyName)
  const repo = usePanelSelector(selectCurrentRepo)
  const message = usePanelSelector(selectMessage)
  const { groups } = useRepositoryViewData(changeView.sort, store)
  return {
    t,
    busy,
    repo,
    view: changeView.view,
    sort: changeView.sort,
    counts: { staged: groups.stagedRows.length, changed: groups.changedRows.length },
    message,
    lists: scm.lists,
    reload: scm.reload,
    commands: scm.commands,
  }
}
