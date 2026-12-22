/**
 * Install one keyed plugin stylesheet into one document.
 *
 * The bundle factory must stay side-effect free, so nothing here touches the
 * DOM at module evaluation. `apply` installs the shared base key through
 * `ctx.effect`, and the lazy chunk components install and release their own
 * feature keys for as long as they are mounted.
 */

import { PACKAGE_ID } from './constants.ts'

/** Stylesheet owners that each get their own document tag and hold count. */
export type StyleKey = 'base' | 'panel' | 'diff' | 'settings'

/** One document's style tag and how many plugin lifetimes currently hold it. */
interface StyleLease {
  /** Key naming the stylesheet this lease owns. */
  key: StyleKey
  /** The style element this document renders. */
  readonly tag: HTMLStyleElement
  /** Whether this module created the tag (as opposed to adopting an existing one). */
  readonly owned: boolean
  /** Number of live disposers. */
  count: number
}

/**
 * Well-known global key for the per-document lease table.
 *
 * Module reloads (the page's plugin hot-swap) replace this module, so the table
 * cannot live only in module scope: the incoming copy and the outgoing cleanup
 * must see the same hold count or one of them would remove a tag the other is
 * still using.
 */
const STYLE_REGISTRY = Symbol.for('dsh-git-sidepanel/styles')

/** Host object carrying the shared lease table across module instances. */
type StyleRegistryHost = typeof globalThis & { [key: symbol]: unknown }

/** One document's leases, keyed by stylesheet owner. */
type DocumentLeases = Map<StyleKey, StyleLease>

/** This module instance's view of the shared table; created on first install. */
let leases: WeakMap<Document, DocumentLeases> | undefined

/**
 * Read the shared lease table, creating it on first use.
 *
 * Deliberately lazy: module evaluation must not publish anything, even an
 * invisible registry, before `apply` runs.
 * @returns the document lease table shared with every module instance.
 */
function leaseTable(): WeakMap<Document, DocumentLeases> {
  if (leases !== undefined) return leases
  const host = globalThis as StyleRegistryHost
  const registered = host[STYLE_REGISTRY]
  leases =
    registered instanceof WeakMap
      ? (registered as WeakMap<Document, DocumentLeases>)
      : new WeakMap<Document, DocumentLeases>()
  host[STYLE_REGISTRY] = leases
  return leases
}

/**
 * Read one document's keyed lease map, migrating a pre-keyed single lease.
 *
 * A module replacement may be the first code to see a table left by an older
 * single-stylesheet build. Reusing that lease object as the base key keeps its
 * hold count visible to the outgoing disposer, so neither side removes a tag
 * the other still holds.
 * @param table - shared document table.
 * @param doc - document whose leases are requested.
 * @returns the writable per-key lease map for the document.
 */
function documentLeases(table: WeakMap<Document, DocumentLeases>, doc: Document): DocumentLeases {
  const current = table.get(doc)
  if (current instanceof Map) return current
  const migrated: DocumentLeases = new Map()
  if (current !== undefined) {
    const legacy = current as unknown as StyleLease
    legacy.key = 'base'
    if (!legacy.tag.hasAttribute('data-style-key')) {
      legacy.tag.setAttribute('data-style-key', 'base')
    }
    migrated.set('base', legacy)
  }
  table.set(doc, migrated)
  return migrated
}

/**
 * Ensure one keyed stylesheet exists in one document.
 *
 * Idempotent per document and safe to call from every plugin lifetime: the
 * first caller creates the tag, later callers share it, and each returned
 * disposer releases one hold. The tag is removed only after the last hold and
 * only when this module created it; an existing tag from another bundle
 * instance is adopted, never removed.
 * @param key - stylesheet owner key.
 * @param css - stylesheet text for that owner.
 * @param target - document to install into; defaults to the global document.
 * @returns disposer releasing this install.
 */
export function installStyles(key: StyleKey, css: string, target?: Document): () => void {
  const doc = target ?? (typeof document === 'undefined' ? undefined : document)
  if (doc === undefined) return () => {}
  const table = leaseTable()
  const byKey = documentLeases(table, doc)
  let lease = byKey.get(key)
  if (lease === undefined) {
    const selector = `style[data-plugin=${JSON.stringify(PACKAGE_ID)}][data-style-key=${JSON.stringify(key)}]`
    const existing = doc.querySelector<HTMLStyleElement>(selector)
    if (existing !== null) {
      lease = { key, tag: existing, owned: false, count: 0 }
    } else {
      const tag = doc.createElement('style')
      tag.setAttribute('data-plugin', PACKAGE_ID)
      tag.setAttribute('data-style-key', key)
      tag.textContent = css
      doc.head.appendChild(tag)
      lease = { key, tag, owned: true, count: 0 }
    }
    byKey.set(key, lease)
  }
  // A replacement module may carry new CSS while the outgoing lifetime still holds a lease.
  if (lease.tag.textContent !== css) lease.tag.textContent = css
  const acquired = lease
  acquired.count += 1
  let active = true
  return () => {
    if (!active) return
    active = false
    acquired.count -= 1
    if (acquired.count > 0) return
    if (byKey.get(key) === acquired) byKey.delete(key)
    if (byKey.size === 0 && table.get(doc) === byKey) table.delete(doc)
    if (acquired.owned) acquired.tag.remove()
  }
}
