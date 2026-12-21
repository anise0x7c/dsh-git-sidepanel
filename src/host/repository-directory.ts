/**
 * Host-assigned repository identities for one plugin lifetime.
 *
 * Each identity is an authenticated, deterministic ciphertext of the Session
 * identity and the canonical repository root. The key lives only in this
 * plugin instance: repeating discovery for the same Session and root yields
 * the same opaque `repoId`, while an identity from another instance, another
 * Session or a tampered value fails authentication before any path is read.
 * Every resolution rechecks that the target still is a repository and still
 * lies in the allowed scope: the repository containing the Session directory,
 * or a repository below it. Unknown, foreign or stale identities all answer
 * with the same dedicated failure. The Session label key is an addressing
 * namespace behind the route fence, not caller authentication.
 */
import {
  createCipheriv,
  createDecipheriv,
  createHmac,
  randomBytes,
  timingSafeEqual,
} from 'node:crypto'
import { realpath } from 'node:fs/promises'
import { isAbsolute, resolve } from 'node:path'
import type { RepositoriesResult } from '../shared/git.ts'
import { GitGraphError } from './errors.ts'
import {
  directoryContains,
  discoverRepositories,
  isRepositoryRoot,
  repositoryEntryOf,
} from './repositories.ts'

/** Length of each per-instance AES-256-GCM and nonce-derivation key. */
const KEY_BYTES = 32
/** AES-GCM nonce length; the nonce is derived deterministically per plaintext. */
const NONCE_BYTES = 12
/** AES-GCM authentication tag length. */
const TAG_BYTES = 16
/** Size of the big-endian Session identity length prefix in the plaintext. */
const SESSION_LENGTH_BYTES = 4
/** Domain label deriving the encryption key from the instance secret. */
const ENCRYPTION_KEY_LABEL = 'encryption'
/** Domain label deriving the nonce key from the instance secret. */
const NONCE_KEY_LABEL = 'nonce'
/** Domain separator for deterministic nonce derivation. */
const NONCE_CONTEXT = 'dsh-git-sidepanel repository identity nonce'

/** One resolved repository identity. */
export interface ResolvedRepository {
  /** Host-assigned identity. */
  readonly repoId: string
  /** Canonical absolute repository root. */
  readonly root: string
}

/** Stateless per-instance repository identity issuer and resolver. */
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

/** Decrypted repository identity bound to one Session and canonical root. */
interface RepositoryIdentity {
  /** Session identity the identity was issued for. */
  readonly sessionId: string
  /** Canonical repository root. */
  readonly root: string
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
 * Derive one 32-byte subkey from the instance secret.
 * @param secret - random per-instance secret.
 * @param label - domain label separating derived keys.
 * @returns the derived key.
 */
function deriveKey(secret: Buffer, label: string): Buffer {
  return createHmac('sha256', secret)
    .update('dsh-git-sidepanel repository identity key\0')
    .update(label)
    .digest()
}

/**
 * Create the stateless identity issuer and resolver of one plugin instance.
 * @returns discovery and identity resolution bound to this instance.
 */
export function createRepositoryDirectory(): RepositoryDirectory {
  // A fresh random secret per plugin instance makes identities from another
  // instance fail authentication instead of naming a repository here.
  const secret = randomBytes(KEY_BYTES)
  const encryptionKey = deriveKey(secret, ENCRYPTION_KEY_LABEL)
  const nonceKey = deriveKey(secret, NONCE_KEY_LABEL)

  /**
   * Derive the deterministic nonce of one plaintext.
   * @param plaintext - framed Session identity and canonical root.
   * @returns the AES-GCM nonce.
   */
  function nonceOf(plaintext: Buffer): Buffer {
    return createHmac('sha256', nonceKey)
      .update(NONCE_CONTEXT)
      .update('\0')
      .update(plaintext)
      .digest()
      .subarray(0, NONCE_BYTES)
  }

  /**
   * Seal one Session identity and canonical root into an opaque wire token.
   * @param sessionId - Session identity.
   * @param root - canonical repository root.
   * @returns unpadded base64url nonce, ciphertext and authentication tag.
   */
  function seal(sessionId: string, root: string): string {
    const session = Buffer.from(sessionId, 'utf8')
    const rootBytes = Buffer.from(root, 'utf8')
    const plaintext = Buffer.alloc(SESSION_LENGTH_BYTES + session.length + rootBytes.length)
    plaintext.writeUInt32BE(session.length, 0)
    session.copy(plaintext, SESSION_LENGTH_BYTES)
    rootBytes.copy(plaintext, SESSION_LENGTH_BYTES + session.length)
    const nonce = nonceOf(plaintext)
    const cipher = createCipheriv('aes-256-gcm', encryptionKey, nonce)
    const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()])
    return Buffer.concat([nonce, ciphertext, cipher.getAuthTag()]).toString('base64url')
  }

  /**
   * Open one wire token after authenticating its ciphertext and nonce.
   * @param repoId - opaque wire identity.
   * @returns the bound Session and canonical root, or null when unusable.
   */
  function open(repoId: string): RepositoryIdentity | null {
    if (repoId.length === 0 || !/^[A-Za-z0-9_-]+$/.test(repoId)) return null
    const token = Buffer.from(repoId, 'base64url')
    // Reject non-canonical spellings whose unused bits decode to the same
    // bytes, so every valid identity has exactly one wire spelling.
    if (token.toString('base64url') !== repoId) return null
    if (token.length < NONCE_BYTES + TAG_BYTES + SESSION_LENGTH_BYTES) return null
    const nonce = token.subarray(0, NONCE_BYTES)
    const tag = token.subarray(token.length - TAG_BYTES)
    const ciphertext = token.subarray(NONCE_BYTES, token.length - TAG_BYTES)
    let plaintext: Buffer
    try {
      const decipher = createDecipheriv('aes-256-gcm', encryptionKey, nonce)
      decipher.setAuthTag(tag)
      plaintext = Buffer.concat([decipher.update(ciphertext), decipher.final()])
    } catch {
      return null
    }
    if (plaintext.length < SESSION_LENGTH_BYTES) return null
    if (!timingSafeEqual(nonce, nonceOf(plaintext))) return null
    const sessionLength = plaintext.readUInt32BE(0)
    if (SESSION_LENGTH_BYTES + sessionLength > plaintext.length) return null
    const sessionBytes = plaintext.subarray(
      SESSION_LENGTH_BYTES,
      SESSION_LENGTH_BYTES + sessionLength,
    )
    const rootBytes = plaintext.subarray(SESSION_LENGTH_BYTES + sessionLength)
    const sessionId = sessionBytes.toString('utf8')
    const root = rootBytes.toString('utf8')
    if (!Buffer.from(sessionId, 'utf8').equals(sessionBytes)) return null
    if (!Buffer.from(root, 'utf8').equals(rootBytes)) return null
    return { sessionId, root }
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
      return {
        sessionDirectory,
        repositories: result.repositories.map((entry) =>
          repositoryEntryOf(entry, seal(sessionId, entry.root)),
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
      return seal(sessionId, rootReal)
    },
    async resolve(sessionId, sessionDirectory, repoId) {
      const identity = open(repoId)
      if (identity === null || identity.sessionId !== sessionId) throw repositoryNotFound()
      if (!isAbsolute(identity.root)) throw repositoryNotFound()
      const sessionReal = await canonical(sessionDirectory)
      if (sessionReal === null) throw repositoryNotFound()
      const rootReal = await canonical(identity.root)
      if (
        rootReal === null ||
        rootReal !== identity.root ||
        !(await isRepositoryRoot(rootReal)) ||
        !allowed(sessionReal, rootReal)
      ) {
        throw repositoryNotFound()
      }
      return { repoId, root: rootReal }
    },
  }
}
