/** Compile-only assertions: included by tsc, never executed by the test runner. */
import type { RepositoryCall, SessionCall, StatusResult } from '../../src/client/types/domain.ts'
import type { GitGraphRequest, HistoryResult, RepositoriesResult } from '../../src/shared/git.ts'

export function assertRpcTypes(
  repository: RepositoryCall,
  session: SessionCall,
  status: StatusResult,
): void {
  const history: Promise<HistoryResult> = repository('history')
  void history
  const earlierHistory: Promise<HistoryResult> = repository('history', { offset: 60 })
  void earlierHistory
  const controlledHistory: Promise<HistoryResult> = repository('history', undefined, {
    signal: new AbortController().signal,
    timeout: 1_000,
  })
  void controlledHistory
  const controlledSession: Promise<RepositoriesResult> = session('repositories', undefined, {
    timeout: 1_000,
  })
  void controlledSession
  // @ts-expect-error Request options live in the third argument and keep their exact shape.
  void session('repositories', undefined, { timeoutMs: 1_000 })
  // @ts-expect-error The history offset is a commit count, not text.
  void repository('history', { offset: '60' })
  void repository('stage', { entries: [{ path: 'src/example.ts' }] })
  void repository('stage', {
    entries: [{ path: 'src/renamed.ts', origPath: 'src/example.ts' }],
  })
  void repository('unstage', { entries: [{ path: 'src/example.ts' }] })
  void repository('discard', {
    side: 'worktree',
    entries: [{ path: 'src/example.ts', untracked: false }],
  })
  void repository('commit', { message: 'Keep the wire contract checked' })
  void repository('diff', { path: 'src/example.ts', staged: true })
  void repository('remotes')
  void repository('fetch')
  void repository('pull')
  void repository('pull', { rebase: true })
  void repository('push')
  void repository('publish')
  void repository('publish', { remote: 'origin' })
  void repository('sync')
  void repository('add-remote', { name: 'origin', url: 'https://example.test/repo.git' })
  void repository('remove-remote', { name: 'origin' })
  void repository('checkout-remote', { remote: 'origin', branch: 'main' })

  const repositories: Promise<RepositoriesResult> = session('repositories')
  void repositories
  void session('repository-sync-states', { repoIds: ['repo-1'] })
  void session('output')
  void session('output', { since: 12 })
  void session('output', { channel: 'commit' })
  void session('clear-output')
  void session('clear-output', { channel: 'git' })
  void session('clone', { url: 'https://example.test/repo.git', path: 'repo' })
  void session('init', { branch: 'main', objectFormat: 'sha256' })
  void session('unwatch', { panel: 'git-panel-1', repoId: 'repo-1' })
  void session('ai-commit-models')

  // @ts-expect-error Session operations do not address a repository.
  void session('status')
  // @ts-expect-error Repository operations cannot use the Session caller.
  void repository('output')
  // @ts-expect-error Repository operations cannot use the Session caller.
  void repository('clone', { url: 'https://example.test/repo.git', path: 'repo' })
  // @ts-expect-error Unknown operation names must not reach the wire.
  void repository('rebase')
  // @ts-expect-error Each operation accepts only its own argument shape.
  void repository('commit', { paths: ['src/example.ts'] })
  // @ts-expect-error Repository-relative file paths are strings.
  void repository('stage', { entries: [{ path: 42 }] })
  // @ts-expect-error Rename sources are repository-relative strings.
  void repository('stage', { entries: [{ path: 'src/example.ts', origPath: 42 }] })
  // @ts-expect-error A discard must name the side it acts on.
  void repository('discard', { entries: [{ path: 'src/example.ts' }] })
  // @ts-expect-error Only the worktree and index sides can be discarded.
  void repository('discard', { side: 'other', entries: [{ path: 'src/example.ts' }] })
  // @ts-expect-error Mutating operations require their arguments.
  void repository('stage')
  // @ts-expect-error Only the Git and commit output channels exist.
  void session('output', { channel: 'other' })
  // @ts-expect-error A diff always addresses a repository-relative path.
  void repository('diff')

  const root: string = status.repo.root
  const cwd: string = status.repo.cwd
  void root
  void cwd

  const request: GitGraphRequest = { sessionId: 'session-1', op: 'status', repoId: 'repo-1' }
  void request
  // @ts-expect-error Repository operations require the Host-assigned identity.
  const invalidStatus: GitGraphRequest = { sessionId: 'session-1', op: 'status' }
  // @ts-expect-error Session identities remain strings even for payload-free operations.
  const invalidSession: GitGraphRequest = { sessionId: 42, op: 'status', repoId: 'repo-1' }
  // @ts-expect-error A stage request cannot omit the paths field.
  const invalidStage: GitGraphRequest = { sessionId: 'session-1', op: 'stage', repoId: 'repo-1' }
  const sessionRequest: GitGraphRequest = { sessionId: 'session-1', op: 'repositories' }
  void sessionRequest
  // @ts-expect-error Session operations carry no repository identity.
  const invalidOutput: GitGraphRequest = { sessionId: 'session-1', op: 'output', repoId: 'r' }
  void invalidStatus
  void invalidSession
  void invalidStage
  void invalidOutput
}
