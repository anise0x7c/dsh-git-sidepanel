/**
 * Minimal render inputs for the browser-half UI tests.
 *
 * The payloads are typed against the shared RPC value types so jsdom tests can
 * mount the built bundle without a running Host. Host behavior itself (paging,
 * mutations, discovery and menu resolution) is covered by the real-DSH tests;
 * tests that need a variation build it from the shared repository record
 * (`createRepo`) and the shared file list.
 */
import type {
  BranchesResult,
  CommitDetails,
  HistoryResult,
  OutputResult,
  RemotesResult,
  RepositoriesResult,
  RepositoryEntry,
  RepositoryStatus,
  StashesResult,
  StatusResult,
  TagsResult,
} from '../../src/shared/git.ts'

/** Seconds captured once per test process, so relative commit times stay stable. */
const now = Math.floor(Date.now() / 1000)

/** Repository record of a successful status call (`cwd` may sit below `root`). */
export const REPO: RepositoryStatus = {
  root: '/repo',
  cwd: '/repo',
  branch: 'main',
  detached: false,
  unborn: false,
  upstream: 'origin/main',
  ahead: 2,
  behind: 1,
  headOid: '0123456789abcdef',
}

/** Default discovered repository entry for the panel's Session directory. */
const REPOSITORY: RepositoryEntry = {
  repoId: 'repo-1',
  name: 'repo',
  root: '/repo',
  relativePath: '',
  containsSession: true,
  kind: 'repository',
}

/** Default `repositories` response: the Session directory's own repository. */
export const REPOSITORIES: RepositoriesResult = {
  sessionDirectory: '/repo',
  repositories: [REPOSITORY],
  truncated: false,
}

/** Default `status` response: an ordinary change, an untracked file, and a conflict. */
export const STATUS: StatusResult = {
  repo: REPO,
  files: [
    { kind: 'ordinary', x: 'M', y: 'M', path: 'src/app.js', conflict: false, untracked: false },
    { kind: 'untracked', x: '?', y: '?', path: 'README.md', conflict: false, untracked: true },
    { kind: 'unmerged', x: 'U', y: 'U', path: 'merge.txt', conflict: true, untracked: false },
  ],
}

/**
 * Default `history` response: the checked-out commit carrying its branch and
 * upstream, and one tagged root commit.
 */
export const HISTORY: HistoryResult = {
  commits: [
    {
      oid: 'a'.repeat(40),
      shortOid: 'aaaaaaa',
      author: 'Ann',
      authoredAt: now - 120,
      refs: 'HEAD -> refs/heads/main, refs/remotes/origin/main',
      subject: 'Fix the sidebar',
      parents: ['b'.repeat(40)],
    },
    {
      oid: 'b'.repeat(40),
      shortOid: 'bbbbbbb',
      author: 'Bob',
      authoredAt: now - 7200,
      refs: 'tag: refs/tags/v1.0',
      subject: 'Initial commit',
      parents: [],
    },
  ],
  hasMore: false,
  references: {
    current: { id: 'refs/heads/main', name: 'main', revision: 'a'.repeat(40) },
    remote: { id: 'refs/remotes/origin/main', name: 'origin/main', revision: 'a'.repeat(40) },
    base: null,
  },
}

/**
 * Build a branch-list response.
 * @param names - branch names in display order.
 * @param current - name rendered as current; defaults to the first.
 * @param remoteBranches - remote-tracking branches; defaults to none.
 * @returns `branches` RPC value.
 */
export function createBranches(
  names: string[],
  current: string = names[0] ?? '',
  remoteBranches: BranchesResult['remoteBranches'] = [],
): BranchesResult {
  return {
    branches: names.map((name) => ({ name, current: name === current })),
    remoteBranches,
  }
}

/** Default `branches` response: the checked-out branch plus one other local branch. */
export const BRANCHES: BranchesResult = createBranches(['main', 'feature/sidebar'])

/** Default `remotes` response: one configured `origin`. */
export const REMOTES: RemotesResult = {
  remotes: [
    {
      name: 'origin',
      fetchUrl: 'https://example.test/repo.git',
      pushUrl: 'https://example.test/repo.git',
    },
  ],
}

/** Default `tags` response: one reachable tag. */
export const TAGS: TagsResult = { tags: ['v1.0'] }

/** Default `stashes` response: one stash newer than the loaded history. */
export const STASHES: StashesResult = {
  stashes: [
    {
      ref: 'stash@{0}',
      oid: 'c'.repeat(40),
      author: 'Ann',
      authoredAt: now - 30,
      message: 'WIP on main: work in progress',
    },
  ],
}

/** Default `commit-details` response for the head commit of `HISTORY`. */
export const COMMIT_DETAILS: CommitDetails = {
  commit: {
    oid: 'a'.repeat(40),
    shortOid: 'aaaaaaa',
    author: 'Ann',
    authoredAt: now - 120,
    refs: 'HEAD -> refs/heads/main, refs/remotes/origin/main',
    parents: ['b'.repeat(40)],
    subject: 'Fix the sidebar',
    body: 'A longer explanation of the fix.',
  },
  files: [
    { path: 'src/app.js', letter: 'M' },
    { path: 'src/added.js', letter: 'A' },
    { path: 'src/renamed.js', origPath: 'src/old.js', letter: 'R' },
    { path: 'docs/gone.md', letter: 'D' },
  ],
  truncated: false,
}

/** Default `output` response: discovery notes and one successful and one failed command. */
export const OUTPUT: OutputResult = {
  entries: [
    {
      seq: 1,
      at: now * 1000,
      level: 'info',
      scope: 'model',
      message: 'Initial repository scan started',
    },
    {
      seq: 2,
      at: now * 1000 + 16,
      level: 'info',
      scope: 'git',
      message: '> git status --porcelain=v2 --branch -z [12ms]',
    },
    {
      seq: 3,
      at: now * 1000 + 120,
      level: 'warning',
      scope: 'git',
      message: '> git fetch [420ms] (1): fatal: could not read from remote repository.',
    },
  ],
  cursor: 3,
  truncated: false,
}

/** Default `output` response for the AI commit channel. */
export const COMMIT_OUTPUT: OutputResult = {
  entries: [
    {
      seq: 1,
      at: now * 1000 + 300,
      level: 'info',
      scope: 'suggest',
      message: 'Commit message generation requested',
    },
    {
      seq: 2,
      at: now * 1000 + 304,
      level: 'info',
      scope: 'suggest',
      message: 'Model route: test-provider/test-model',
    },
    {
      seq: 3,
      at: now * 1000 + 402,
      level: 'info',
      scope: 'suggest',
      message:
        'Prompt: 2 file excerpt(s), 1 recent subject(s), 3200 characters, truncated: no, skipped credential paths: 0',
    },
    {
      seq: 4,
      at: now * 1000 + 1214,
      level: 'info',
      scope: 'suggest',
      message: 'Commit message generated: 42 characters in 910 ms',
    },
  ],
  cursor: 4,
  truncated: false,
}

/** Default `output` response for the plugin channel. */
export const PLUGIN_OUTPUT: OutputResult = {
  entries: [
    {
      seq: 1,
      at: now * 1000 + 640,
      level: 'warning',
      scope: 'trust',
      message: 'origin',
    },
    {
      seq: 2,
      at: now * 1000 + 900,
      level: 'error',
      scope: 'dispatch',
      message: '[git-command-failed] git status --porcelain=v2 failed',
    },
  ],
  cursor: 2,
  truncated: false,
}

/**
 * Build a repository record from the shared one.
 * @param overrides - fields to replace (`cwd`, `upstream`, ...).
 * @returns repository record.
 */
export function createRepo(overrides: Partial<RepositoryStatus> = {}): RepositoryStatus {
  return { ...REPO, ...overrides }
}

/**
 * Build a `status` response.
 *
 * @param options - overrides.
 * @param options.repo - repository record.
 * @param options.files - changed-file records.
 * @returns `status` RPC value.
 */
export function createStatus({
  repo = REPO,
  files = [],
}: {
  repo?: RepositoryStatus
  files?: StatusResult['files']
} = {}): StatusResult {
  return { repo, files }
}
