/**
 * Host-assigned repository identities for one plugin lifetime.
 *
 * Each Session keeps a bounded directory mapping opaque `repoId` values to
 * canonical repository roots. Every resolution rechecks that the target still
 * is a repository and still lies in the allowed scope: the repository
 * containing the Session directory, or a repository below it. Unknown,
 * foreign or stale identities all answer with the same dedicated failure.
 * The Session label key is an addressing namespace behind the route fence, not
 * caller authentication.
 */
import { randomBytes } from 'node:crypto'
import { realpath } from 'node:fs/promises'
import { resolve } from 'node:path'
import type { RepositoriesResult } from '../shared/git.ts'
import { GitGraphError } from './errors.ts'
import {
  directoryContains,
  discoverRepositories,
  isRepositoryRoot,
  repositoryEntryOf,
} from './repositories.ts'

/** Largest number of repository identities kept for one Session. */
export const MAX_REPOSITORIES_PER_SESSION = 128
/** Largest number of Session directories kept at once. */
export const MAX_SESSION_DIRECTORIES = 128

/** One resolved repository identity. */
export interface ResolvedRepository {
  /** Host-assigned identity. */
  readonly repoId: string
  /** Canonical absolute repository root. */
  readonly root: string
}

/** The per-instance repository identity directory and discovery entry point. */
export interface RepositoryDirectory {
  /**
   * Discover repositories for one Session and assign identities to each.
   * @param sessionId - Session identity.
   * @param sessionDirectory - absolute Session working directory.
   * @returns the wire repository list.
   */
  discover(sessionId: string, sessionDirectory: string): Promise<RepositoriesResult>
  /**
   * Return the identity of an existing repository after clone or creation.
   * @param sessionId - Session identity.
   * @param sessionDirectory - absolute Session working directory.
   * @param root - repository root created or cloned.
   * @returns the Host-assigned identity.
   */
  ensure(sessionId: string, sessionDirectory: string, root: string): Promise<string>
  /**
   * Resolve one identity and recheck its target.
   * @param sessionId - Session identity.
   * @param sessionDirectory - absolute Session working directory.
   * @param repoId - wire identity.
   * @returns canonical repository root.
   */
  resolve(sessionId: string, sessionDirectory: string, repoId: string): Promise<ResolvedRepository>
}

/** Failure shared by every unusable repository identity. */
function repositoryNotFound(): GitGraphError {
  return new GitGraphError('repository-not-found', 'That repository is no longer available.', 404)
}

/** One Session's identity maps, kept in least-recently-used order. */
interface SessionRepositories {
  /** Identity to canonical root. */
  readonly byId: Map<string, string>
  /** Canonical root to identity. */
  readonly byRoot: Map<string, string>
}

/**
 * Canonicalize one path.
 * @param path - path that must exist.
 * @returns canonical path, or null when it cannot be resolved.
 */
async function canonical(path: string): Promise<string | null> {
  try {
    return await realpath(resolve(path))
  } catch {
    return null
  }
}

/**
 * Create the identity directory of one plugin instance.
 * @returns discovery and identity resolution bound to this instance.
 */
export function createRepositoryDirectory(): RepositoryDirectory {
  const sessions = new Map<string, SessionRepositories>()
  // A per-instance prefix keeps an identity issued by an earlier plugin
  // instance from ever naming a different repository after a reload: stale
  // identities from another instance are unknown here, not silently reused.
  const instance = randomBytes(9).toString('base64url')
  let nextId = 0

  /**
   * Find or create one Session's bounded directory.
   * @param sessionId - Session identity.
   * @param create - whether a missing entry may be created.
   * @returns the Session directory, or undefined when absent and not created.
   */
  function sessionOf(sessionId: string, create: boolean): SessionRepositories | undefined {
    const known = sessions.get(sessionId)
    if (known !== undefined) {
      sessions.delete(sessionId)
      sessions.set(sessionId, known)
      return known
    }
    if (!create) return undefined
    if (sessions.size >= MAX_SESSION_DIRECTORIES) {
      const oldest = sessions.keys().next()
      if (!oldest.done) sessions.delete(oldest.value)
    }
    const created: SessionRepositories = { byId: new Map(), byRoot: new Map() }
    sessions.set(sessionId, created)
    return created
  }

  /**
   * Mark one identity as the most recently used.
   * @param session - Session directory.
   * @param repoId - identity.
   * @param root - canonical root.
   */
  function touch(session: SessionRepositories, repoId: string, root: string): void {
    session.byId.delete(repoId)
    session.byId.set(repoId, root)
    session.byRoot.delete(root)
    session.byRoot.set(root, repoId)
  }

  /**
   * Drop one identity from both maps.
   * @param session - Session directory.
   * @param repoId - identity to drop.
   */
  function remove(session: SessionRepositories, repoId: string): void {
    const root = session.byId.get(repoId)
    if (root === undefined) return
    session.byId.delete(repoId)
    if (session.byRoot.get(root) === repoId) session.byRoot.delete(root)
  }

  /**
   * Assign or reuse one Session's identity for a canonical root.
   * @param session - Session directory.
   * @param root - canonical root.
   * @returns the identity.
   */
  function assign(session: SessionRepositories, root: string): string {
    const existing = session.byRoot.get(root)
    if (existing !== undefined) {
      touch(session, existing, root)
      return existing
    }
    if (session.byId.size >= MAX_REPOSITORIES_PER_SESSION) {
      const oldest = session.byId.keys().next()
      if (!oldest.done) remove(session, oldest.value)
    }
    nextId += 1
    const repoId = `repo-${instance}-${nextId.toString(36)}`
    session.byId.set(repoId, root)
    session.byRoot.set(root, repoId)
    return repoId
  }

  /**
   * Whether one canonical root may be addressed from one Session directory.
   * @param sessionReal - canonical Session directory.
   * @param rootReal - canonical repository root.
   * @returns true for the containing repository or a repository below it.
   */
  function allowed(sessionReal: string, rootReal: string): boolean {
    return directoryContains(rootReal, sessionReal) || directoryContains(sessionReal, rootReal)
  }

  return {
    async discover(sessionId, sessionDirectory) {
      const result = await discoverRepositories(sessionDirectory)
      const session = sessionOf(sessionId, true) as SessionRepositories
      return {
        sessionDirectory,
        repositories: result.repositories.map((entry) =>
          repositoryEntryOf(entry, assign(session, entry.root)),
        ),
        truncated: result.truncated,
      }
    },
    async ensure(sessionId, sessionDirectory, root) {
      const sessionReal = await canonical(sessionDirectory)
      const rootReal = await canonical(root)
      if (
        sessionReal === null ||
        rootReal === null ||
        !(await isRepositoryRoot(rootReal)) ||
        !allowed(sessionReal, rootReal)
      ) {
        throw new GitGraphError('not-a-repository', 'The repository could not be resolved.', 409)
      }
      const session = sessionOf(sessionId, true) as SessionRepositories
      return assign(session, rootReal)
    },
    async resolve(sessionId, sessionDirectory, repoId) {
      const session = sessionOf(sessionId, false)
      const stored = session?.byId.get(repoId)
      if (session === undefined || stored === undefined) throw repositoryNotFound()
      const sessionReal = await canonical(sessionDirectory)
      const rootReal = await canonical(stored)
      if (
        sessionReal === null ||
        rootReal === null ||
        rootReal !== stored ||
        !(await isRepositoryRoot(rootReal)) ||
        !allowed(sessionReal, rootReal)
      ) {
        remove(session, repoId)
        throw repositoryNotFound()
      }
      touch(session, repoId, rootReal)
      return { repoId, root: rootReal }
    },
  }
}
