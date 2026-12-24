/**
 * One selected repository's Workspace block: its commit box, staged and
 * unstaged change groups, clean note and optional repository header. Every
 * callback is bound to this repository's canonical root so a commit, stage,
 * unstage, discard or suggestion applies to this repository only.
 */

import type { RefObject } from 'react'
import * as React from 'react'
import { errorText } from '../../git/format.ts'
import { ChevronRightIcon, RepoIcon, RepoSelectedIcon } from '../../icons.tsx'
import type {
  MenuTarget,
  MenuTargetDetail,
  MenuTargetKind,
  MenuTriggerFactory,
} from '../../menu/trigger.ts'
import controls from '../../styles/controls.module.css'
import { cx } from '../../styles/cx.ts'
import foundation from '../../styles/foundation.module.css'
import states from '../../styles/states.module.css'
import type { ChangeEntry, RepositoryStatus } from '../../types/domain.ts'
import type { LocaleBinder } from '../../types/dsh.ts'
import { changeGroupSectionPrefix, visibleChangeGroups } from '../change-groups.ts'
import type { CommitMode } from '../commit-mode.ts'
import type { ChangeViewState } from '../hooks/useChangeView.ts'
import type { WorkspaceRepositoryView } from '../hooks/useRepositoryView.ts'
import { IndentGuides, IndentGuidesProvider, useIndentGuideHover } from '../IndentGuides.tsx'
import { indentForLevel, sectionGuideColumns, workspaceGroupLevel } from '../indent.ts'
import { ChangeGroups } from './ChangeGroups.tsx'
import { CommitBox } from './CommitBox.tsx'
import classes from './WorkspaceSection.module.css'

/** One repository-body block that carries the repository-level guide line. */
function GuidedBlock(props: {
  readonly columns: readonly number[]
  readonly scopes: readonly string[]
  readonly bridge: boolean
  readonly className: string | undefined
  readonly style?: React.CSSProperties
  readonly children: React.ReactNode
}): React.ReactElement {
  const guideHover = useIndentGuideHover(props.columns, props.scopes)
  return (
    <div
      className={cx(controls.guideHost, props.className, props.bridge && classes.guideBridge)}
      style={props.style}
      {...guideHover}
    >
      <IndentGuides columns={props.columns} scopes={props.scopes} />
      {props.children}
    </div>
  )
}

/** Actions one repository block invokes, each already scoped by the block. */
export interface WorkspaceRepositoryActions {
  /** Update one repository's commit message draft. */
  readonly setMessage: (repoKey: string, text: string) => void
  /** Commit one repository in the chosen mode. */
  readonly requestCommit: (repoKey: string, mode: CommitMode) => void
  /** Ask the model for one repository's commit message. */
  readonly suggest: (repoKey: string) => void
  /** Stop the running suggestion of one repository. */
  readonly stopSuggest: (repoKey: string) => void
  /** Open or close one repository's commit action menu. */
  readonly toggleCommitMenu: (repoKey: string) => void
  /** Stage entries of one repository. */
  readonly stage: (repoKey: string, entries: readonly ChangeEntry[]) => void
  /** Unstage entries of one repository. */
  readonly unstage: (repoKey: string, entries: readonly ChangeEntry[]) => void
  /** Ask to discard one entry of one repository. */
  readonly discard: (repoKey: string, entry: ChangeEntry) => void
  /** Ask to discard every changed entry of one repository. */
  readonly discardAll: (repoKey: string, entries: readonly ChangeEntry[]) => void
  /** Open one repository entry's diff. */
  readonly openDiff: (repoKey: string, entry: ChangeEntry, mode: 'staged' | 'changes') => void
  /** Retry this repository's Workspace status read. */
  readonly reload: (repoKey: string) => void
}

/** Props of one rendered repository block. */
export interface WorkspaceRepositoryProps {
  /** Locale binder. */
  readonly t: LocaleBinder
  /** Repository data derived for this render. */
  readonly view: WorkspaceRepositoryView
  /** Whether the repository header is shown because several are selected. */
  readonly showHeader: boolean
  /** Open state per section id. */
  readonly openSections: Readonly<Record<string, boolean>>
  /** Toggle one change-group section. */
  readonly onToggleSection: (id: string) => void
  /** Keep collapsed group bodies mounted while a pane folds. */
  readonly foldBodies: boolean
  /** File view, sort and collapsed folders. */
  readonly changeView: ChangeViewState
  /** Scoped repository actions. */
  readonly actions: WorkspaceRepositoryActions
  /** Whether this repository's commit action menu is open. */
  readonly commitMenuOpen: boolean
  /** Shared commit-menu wrapper ref while this repository owns the menu. */
  readonly commitMenuWrapRef?: RefObject<HTMLDivElement | null>
  /** Shared commit-menu trigger ref while this repository owns the menu. */
  readonly commitMenuTriggerRef?: RefObject<HTMLButtonElement | null>
  /** Clean-workspace sync action of the active repository. */
  readonly activeSync: {
    readonly syncCount: number
    readonly onSync: () => void
    readonly canPush: boolean
  }
  /** Whether another repository's suggestion already owns the model request. */
  readonly canSuggest: boolean
  /** Host context-menu trigger binding, or null. */
  readonly menuTrigger: MenuTriggerFactory | null
  /** Build a group-header menu target. */
  readonly sectionTarget: (section: string) => MenuTarget
  /** Build a file-row menu target. */
  readonly rowTarget: (kind: MenuTargetKind, detail: MenuTargetDetail) => MenuTarget
}

/** Resolve the branch label of one repository summary. */
function branchLabel(t: LocaleBinder, repo: RepositoryStatus | null): string {
  if (repo === null) return ''
  if (repo.detached === true) return t('branch.detached')
  if (repo.unborn === true) return t('branch.unborn')
  return repo.branch ?? ''
}

/**
 * Render one repository's commit box and change groups.
 * @param props - repository view, scoped actions and section state.
 * @returns the repository Workspace block.
 */
export function WorkspaceRepository(props: WorkspaceRepositoryProps): React.ReactElement {
  const { t, view, actions, changeView } = props
  const label = branchLabel(t, view.repo)
  const groups = view.groups
  const locked = view.locked
  const canAct = view.repo !== null && view.busy === null && !locked
  const sectionId = changeGroupSectionPrefix(view.key)
  const repositoryOpen = !props.showHeader || props.openSections[sectionId] !== false
  const groupLevel = workspaceGroupLevel(props.showHeader)
  const contentIndent = indentForLevel(groupLevel)
  const repositoryGuides = props.showHeader ? sectionGuideColumns(2) : []
  const repositoryGuideScopes = props.showHeader ? ['repository'] : []
  const showsUntrackedNote = view.status?.untrackedCollapsed === true
  const showsFailureNote = !view.isActive && view.failure !== null && !view.loading
  const showsGroups = visibleChangeGroups(groups).length > 0
  const guidedAfter = (index: number): boolean => {
    if (!props.showHeader) return false
    const following = [showsUntrackedNote, showsFailureNote, showsGroups, view.clean]
    return following.slice(index).some((shown) => shown)
  }
  const bodyId = React.useId()
  const sectionRef = React.useRef<HTMLElement | null>(null)
  return (
    <IndentGuidesProvider containerRef={sectionRef}>
      <section
        ref={sectionRef}
        className={classes.repository}
        data-workspace-repository={view.key}
        aria-label={view.name}
      >
        {props.showHeader ? (
          <div className={classes.repositoryHeader}>
            <button
              type='button'
              className={classes.repositoryToggle}
              style={{ paddingLeft: `${6 + indentForLevel(1)}px` }}
              aria-expanded={repositoryOpen}
              aria-controls={bodyId}
              onClick={() => props.onToggleSection(sectionId)}
            >
              <span className={foundation.chevron} data-open={repositoryOpen ? 'true' : 'false'}>
                <ChevronRightIcon size={12} />
              </span>
              <span className={classes.repositoryIcon} aria-hidden='true'>
                {view.isActive ? <RepoSelectedIcon size={16} /> : <RepoIcon size={16} />}
              </span>
              <span className={classes.repositoryName}>{view.name}</span>
              {label === '' ? null : <span className={classes.repositoryBranch}>{label}</span>}
            </button>
          </div>
        ) : null}
        <div id={bodyId} className={classes.repositoryBody} hidden={!repositoryOpen}>
          <GuidedBlock
            columns={repositoryGuides}
            scopes={repositoryGuideScopes}
            bridge={guidedAfter(0)}
            className={classes.repositoryCommit}
            style={{ paddingLeft: `${contentIndent}px` }}
          >
            <CommitBox
              t={t}
              message={view.message}
              hint={t(groups.stagedRows.length > 0 ? 'commit.hint' : 'commit.hintNone')}
              placeholder={t('commit.placeholder', { branch: label })}
              busy={view.busy}
              locked={locked}
              menuOpen={props.commitMenuOpen}
              {...(props.commitMenuOpen && props.commitMenuWrapRef !== undefined
                ? { menuWrapRef: props.commitMenuWrapRef }
                : {})}
              {...(props.commitMenuOpen && props.commitMenuTriggerRef !== undefined
                ? { menuTriggerRef: props.commitMenuTriggerRef }
                : {})}
              onToggleMenu={() => actions.toggleCommitMenu(view.key)}
              onChoose={(mode) => actions.requestCommit(view.key, mode)}
              syncCount={view.isActive ? props.activeSync.syncCount : 0}
              onSync={props.activeSync.onSync}
              canPush={view.isActive ? props.activeSync.canPush : view.repo?.upstream != null}
              canSuggest={props.canSuggest}
              suggesting={view.suggesting}
              onChange={(text) => actions.setMessage(view.key, text)}
              onSuggest={() => actions.suggest(view.key)}
              onStopSuggest={() => actions.stopSuggest(view.key)}
            />
          </GuidedBlock>
          {showsUntrackedNote ? (
            <GuidedBlock
              columns={repositoryGuides}
              scopes={repositoryGuideScopes}
              bridge={guidedAfter(1)}
              className={states.note}
              style={{ paddingLeft: `${6 + contentIndent}px` }}
            >
              {t('workspace.untrackedCollapsed')}
            </GuidedBlock>
          ) : null}
          {showsFailureNote ? (
            <GuidedBlock
              columns={repositoryGuides}
              scopes={repositoryGuideScopes}
              bridge={guidedAfter(2)}
              className={states.note}
              style={{ paddingLeft: `${6 + contentIndent}px` }}
            >
              {errorText(t, view.failure)}{' '}
              <button
                type='button'
                className={controls.linkBtn}
                onClick={() => actions.reload(view.key)}
              >
                {t('retry')}
              </button>
            </GuidedBlock>
          ) : null}
          <ChangeGroups
            t={t}
            mergeRows={groups.mergeRows}
            stagedRows={groups.stagedRows}
            changedRows={groups.changedRows}
            view={changeView.view}
            sort={changeView.sort}
            collapsedFolders={changeView.collapsedFolders}
            onToggleFolder={changeView.toggleFolder}
            openSections={props.openSections}
            foldBodies={props.foldBodies}
            busy={view.busy !== null || locked}
            canAct={canAct}
            onToggleSection={props.onToggleSection}
            onStage={(entries) => actions.stage(view.key, entries)}
            onUnstage={(entries) => actions.unstage(view.key, entries)}
            onOpenDiff={(entry, mode) => actions.openDiff(view.key, entry, mode)}
            onDiscard={(entry) => actions.discard(view.key, entry)}
            onDiscardAll={() => actions.discardAll(view.key, groups.changedRows)}
            menuTrigger={props.menuTrigger}
            sectionTarget={props.sectionTarget}
            rowTarget={props.rowTarget}
            sectionIdPrefix={sectionId}
            level={groupLevel}
          />
          {view.clean ? (
            <GuidedBlock
              columns={repositoryGuides}
              scopes={repositoryGuideScopes}
              bridge={false}
              className={states.clean}
              style={{ paddingLeft: `${12 + contentIndent}px` }}
            >
              <span className={states.cleanTitle}>{t('clean.title')}</span>
              <span className={states.cleanDesc}>{t('clean.desc')}</span>
            </GuidedBlock>
          ) : null}
        </div>
      </section>
    </IndentGuidesProvider>
  )
}
