/**
 * Feature-scoped bindings for one mounted panel.
 *
 * Each context carries exactly one feature's binding: the callbacks and
 * feature-owned local state that its consumers invoke. Panel state stays in
 * the store and is read through narrow selectors; a binding here is the single
 * instance created for a side effect (subscription, read lifecycle, focus
 * origin, lazy list cache or menu command bus) so no view can mount a second
 * copy. The root composition calls every feature hook once and provides these
 * values; no value is a whole panel state or runtime bundle.
 */

import type { Context, RefObject } from 'react'
import * as React from 'react'
import { createContext, useContext } from 'react'
import type { MenuTriggerFactory } from '../menu/trigger.ts'
import type { ConfirmState } from './confirm.ts'
import type { BranchesState } from './hooks/useBranches.ts'
import type { ChangeActionsState } from './hooks/useChangeActions.ts'
import type { ChangeViewState } from './hooks/useChangeView.ts'
import type { CommitActionMenuState } from './hooks/useCommitActionMenu.ts'
import type { CommitDetailsState } from './hooks/useCommitDetails.ts'
import type { CommitExpansionState } from './hooks/useCommitExpansion.ts'
import type { CommitMenuActionsState } from './hooks/useCommitMenuActions.ts'
import type { OutputLogState } from './hooks/useOutputLog.ts'
import type { PanelDiffActions } from './hooks/usePanelDiffTabs.ts'
import type { PanelLayoutState } from './hooks/usePanelLayout.ts'
import type { RemoteActionsState } from './hooks/useRemoteActions.ts'
import type { RepoStatusState } from './hooks/useRepoStatus.ts'
import type { RepositoryDiscoveryState } from './hooks/useRepositoryDiscovery.ts'
import type { RepositoryRowsState } from './hooks/useRepositoryRows.ts'
import type { ScmActionsState } from './hooks/useScmActions.ts'
import type { PanelSurfaceEvent } from './panel-model.ts'

/** Surface controls the views dispatch to: the side-effect confirm binding. */
export interface PanelSurfaceBinding {
  /** Dispatch one surface transition event. */
  readonly dispatch: (event: PanelSurfaceEvent) => void
  /** Open a confirmation, or close the open one with null. */
  readonly openConfirm: (value: ConfirmState | null) => void
  /** Close the remote overflow menu. */
  readonly closeRemoteMenu: () => void
}

/** Toolbar picker focus binding shared by its trigger and picker prompt. */
export interface PanelPickerBinding {
  /** Ref of the picker trigger, used to restore focus when the panel closes. */
  readonly triggerRef: RefObject<HTMLButtonElement | null>
  /** Close the picker prompt and restore its trigger focus. */
  readonly closePicker: () => void
}

/** Repository read callbacks views invoke; state comes from selectors. */
export interface RepositoryReadsBinding {
  /** Discover repositories again. */
  readonly reloadRepositories: RepositoryDiscoveryState['reload']
  /** Load the selected repository's status. */
  readonly loadStatus: RepoStatusState['loadStatus']
  /** Reload the newest history page and return the graph pane to the top. */
  readonly reloadHistory: () => Promise<void>
  /** Append the next page of earlier commits. */
  readonly loadMoreHistory: () => Promise<void>
  /** Load or reload one selected repository's Workspace status. */
  readonly reloadWorkspaceStatus: (
    repoKey: string,
    options?: { readonly silent?: boolean },
  ) => Promise<void>
}

/** Host menu wiring views use for targets and context-menu triggers. */
export interface PanelMenuBinding {
  /** Per-panel id used to keep commands scoped to this panel. */
  readonly panelId: string
  /** Host context-menu trigger binding, or null when menus are unavailable. */
  readonly menuTrigger: MenuTriggerFactory | null
}

interface FeatureProviderProps<Value> {
  readonly value: Value
  readonly children: React.ReactNode
}

function useRequiredContext<Value>(context: Context<Value | null>, label: string): Value {
  const value = useContext(context)
  if (value === null) throw new Error(`${label} views must render inside its panel provider`)
  return value
}

const PanelLayoutContext = createContext<PanelLayoutState | null>(null)
export function PanelLayoutProvider({
  value,
  children,
}: FeatureProviderProps<PanelLayoutState>): React.ReactElement {
  return <PanelLayoutContext.Provider value={value}>{children}</PanelLayoutContext.Provider>
}
export function usePanelLayoutBinding(): PanelLayoutState {
  return useRequiredContext(PanelLayoutContext, 'panel layout')
}

const PanelChangeViewContext = createContext<ChangeViewState | null>(null)
export function PanelChangeViewProvider({
  value,
  children,
}: FeatureProviderProps<ChangeViewState>): React.ReactElement {
  return <PanelChangeViewContext.Provider value={value}>{children}</PanelChangeViewContext.Provider>
}
export function usePanelChangeViewBinding(): ChangeViewState {
  return useRequiredContext(PanelChangeViewContext, 'change view')
}

const PanelSurfaceBindingContext = createContext<PanelSurfaceBinding | null>(null)
export function PanelSurfaceBindingProvider({
  value,
  children,
}: FeatureProviderProps<PanelSurfaceBinding>): React.ReactElement {
  return (
    <PanelSurfaceBindingContext.Provider value={value}>
      {children}
    </PanelSurfaceBindingContext.Provider>
  )
}
export function usePanelSurfaceBinding(): PanelSurfaceBinding {
  return useRequiredContext(PanelSurfaceBindingContext, 'panel surfaces')
}

const PanelRefreshContext = createContext<(() => void) | null>(null)
export function PanelRefreshProvider({
  value,
  children,
}: FeatureProviderProps<() => void>): React.ReactElement {
  return <PanelRefreshContext.Provider value={value}>{children}</PanelRefreshContext.Provider>
}
export function usePanelRefreshCommand(): () => void {
  return useRequiredContext(PanelRefreshContext, 'panel refresh')
}

const PanelPickerContext = createContext<PanelPickerBinding | null>(null)
export function PanelPickerProvider({
  value,
  children,
}: FeatureProviderProps<PanelPickerBinding>): React.ReactElement {
  return <PanelPickerContext.Provider value={value}>{children}</PanelPickerContext.Provider>
}
export function usePanelPickerBinding(): PanelPickerBinding {
  return useRequiredContext(PanelPickerContext, 'picker focus')
}

const PanelRepositoryReadsContext = createContext<RepositoryReadsBinding | null>(null)
export function PanelRepositoryReadsProvider({
  value,
  children,
}: FeatureProviderProps<RepositoryReadsBinding>): React.ReactElement {
  return (
    <PanelRepositoryReadsContext.Provider value={value}>
      {children}
    </PanelRepositoryReadsContext.Provider>
  )
}
export function useRepositoryReadsBinding(): RepositoryReadsBinding {
  return useRequiredContext(PanelRepositoryReadsContext, 'repository reads')
}

const PanelMenuContext = createContext<PanelMenuBinding | null>(null)
export function PanelMenuProvider({
  value,
  children,
}: FeatureProviderProps<PanelMenuBinding>): React.ReactElement {
  return <PanelMenuContext.Provider value={value}>{children}</PanelMenuContext.Provider>
}
export function usePanelMenuBinding(): PanelMenuBinding {
  return useRequiredContext(PanelMenuContext, 'panel menu')
}

const PanelChangeActionsContext = createContext<ChangeActionsState | null>(null)
export function PanelChangeActionsProvider({
  value,
  children,
}: FeatureProviderProps<ChangeActionsState>): React.ReactElement {
  return (
    <PanelChangeActionsContext.Provider value={value}>
      {children}
    </PanelChangeActionsContext.Provider>
  )
}
export function usePanelChangeActionsBinding(): ChangeActionsState {
  return useRequiredContext(PanelChangeActionsContext, 'change actions')
}

const PanelCommitMenuContext = createContext<CommitActionMenuState | null>(null)
export function PanelCommitMenuProvider({
  value,
  children,
}: FeatureProviderProps<CommitActionMenuState>): React.ReactElement {
  return <PanelCommitMenuContext.Provider value={value}>{children}</PanelCommitMenuContext.Provider>
}
export function usePanelCommitMenuBinding(): CommitActionMenuState {
  return useRequiredContext(PanelCommitMenuContext, 'commit action menu')
}

const PanelBranchesContext = createContext<BranchesState | null>(null)
export function PanelBranchesProvider({
  value,
  children,
}: FeatureProviderProps<BranchesState>): React.ReactElement {
  return <PanelBranchesContext.Provider value={value}>{children}</PanelBranchesContext.Provider>
}
export function usePanelBranchesBinding(): BranchesState {
  return useRequiredContext(PanelBranchesContext, 'branches')
}

const PanelReferencesContext = createContext<CommitMenuActionsState | null>(null)
export function PanelReferencesProvider({
  value,
  children,
}: FeatureProviderProps<CommitMenuActionsState>): React.ReactElement {
  return <PanelReferencesContext.Provider value={value}>{children}</PanelReferencesContext.Provider>
}
export function usePanelReferencesBinding(): CommitMenuActionsState {
  return useRequiredContext(PanelReferencesContext, 'commit references')
}

const PanelRemoteContext = createContext<RemoteActionsState | null>(null)
export function PanelRemoteProvider({
  value,
  children,
}: FeatureProviderProps<RemoteActionsState>): React.ReactElement {
  return <PanelRemoteContext.Provider value={value}>{children}</PanelRemoteContext.Provider>
}
export function usePanelRemoteBinding(): RemoteActionsState {
  return useRequiredContext(PanelRemoteContext, 'remote actions')
}

const PanelOutputContext = createContext<OutputLogState | null>(null)
export function PanelOutputProvider({
  value,
  children,
}: FeatureProviderProps<OutputLogState>): React.ReactElement {
  return <PanelOutputContext.Provider value={value}>{children}</PanelOutputContext.Provider>
}
export function usePanelOutputBinding(): OutputLogState {
  return useRequiredContext(PanelOutputContext, 'output log')
}

const PanelDetailsContext = createContext<CommitDetailsState | null>(null)
export function PanelDetailsProvider({
  value,
  children,
}: FeatureProviderProps<CommitDetailsState>): React.ReactElement {
  return <PanelDetailsContext.Provider value={value}>{children}</PanelDetailsContext.Provider>
}
export function usePanelDetailsBinding(): CommitDetailsState {
  return useRequiredContext(PanelDetailsContext, 'commit details')
}

const PanelExpansionContext = createContext<CommitExpansionState | null>(null)
export function PanelExpansionProvider({
  value,
  children,
}: FeatureProviderProps<CommitExpansionState>): React.ReactElement {
  return <PanelExpansionContext.Provider value={value}>{children}</PanelExpansionContext.Provider>
}
export function usePanelExpansionBinding(): CommitExpansionState {
  return useRequiredContext(PanelExpansionContext, 'commit expansion')
}

const PanelDiffContext = createContext<PanelDiffActions | null>(null)
export function PanelDiffProvider({
  value,
  children,
}: FeatureProviderProps<PanelDiffActions>): React.ReactElement {
  return <PanelDiffContext.Provider value={value}>{children}</PanelDiffContext.Provider>
}
export function usePanelDiffBinding(): PanelDiffActions {
  return useRequiredContext(PanelDiffContext, 'diff tabs')
}

const PanelScmContext = createContext<ScmActionsState | null>(null)
export function PanelScmProvider({
  value,
  children,
}: FeatureProviderProps<ScmActionsState>): React.ReactElement {
  return <PanelScmContext.Provider value={value}>{children}</PanelScmContext.Provider>
}
export function usePanelScmBinding(): ScmActionsState {
  return useRequiredContext(PanelScmContext, 'source control menu')
}

const PanelRepositoryRowsContext = createContext<RepositoryRowsState | null>(null)
export function PanelRepositoryRowsProvider({
  value,
  children,
}: FeatureProviderProps<RepositoryRowsState>): React.ReactElement {
  return (
    <PanelRepositoryRowsContext.Provider value={value}>
      {children}
    </PanelRepositoryRowsContext.Provider>
  )
}
export function usePanelRepositoryRowsBinding(): RepositoryRowsState {
  return useRequiredContext(PanelRepositoryRowsContext, 'repository rows')
}
