/**
 * Direct unit tests for the shared asynchronous guard scopes.
 *
 * These import `src/client/panel/async-guard.ts` directly — no React, no DOM,
 * no built bundle — and pin the three promises every hook relies on: the
 * newest request wins, a dropped request never comes back, and a repository
 * generation survives A -> B -> A.
 */

import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import {
  advanceGeneration,
  createKeyedTokenScope,
  createTokenScope,
  initialGeneration,
} from '../../src/client/panel/async-guard.ts'
import type { RpcCall } from '../../src/client/types/domain.ts'

/** One caller stand-in; only its identity matters to the guards. */
function caller(): RpcCall {
  return (async () => ({ ok: true })) as unknown as RpcCall & { readonly name: string }
}

describe('request scope', () => {
  test('the newest request wins and earlier tokens go stale', () => {
    const scope = createTokenScope()
    const first = scope.begin()
    const second = scope.begin()
    assert.notEqual(first, second)
    assert.equal(scope.isCurrent(first), false)
    assert.equal(scope.isCurrent(second), true)
    assert.equal(scope.current(), second)
  })

  test('invalidating drops an in-flight answer without starting a request', () => {
    const scope = createTokenScope()
    const token = scope.begin()
    scope.invalidate()
    assert.equal(scope.isCurrent(token), false)
    assert.equal(scope.current(), token + 1)
  })

  test('a stale token never becomes current again', () => {
    const scope = createTokenScope()
    const token = scope.begin()
    scope.begin()
    scope.begin()
    assert.equal(scope.isCurrent(token), false)
  })
})

describe('keyed request scope', () => {
  test('one key never disturbs another key', () => {
    const scope = createKeyedTokenScope()
    const kept = scope.begin('a')
    const dropped = scope.begin('b')
    scope.invalidate('b')
    assert.equal(scope.isCurrent('a', kept), true)
    assert.equal(scope.isCurrent('b', dropped), false)
  })

  test('reading a key again replaces only that key', () => {
    const scope = createKeyedTokenScope()
    const first = scope.begin('a')
    const second = scope.begin('a')
    const other = scope.begin('b')
    assert.equal(scope.isCurrent('a', first), false)
    assert.equal(scope.isCurrent('a', second), true)
    assert.equal(scope.isCurrent('b', other), true)
  })

  test('an unknown key reads as stale', () => {
    const scope = createKeyedTokenScope()
    assert.equal(scope.isCurrent('missing', 1), false)
  })
})

describe('repository generation', () => {
  test('an unchanged identity keeps its token', () => {
    const call = caller()
    const generation = initialGeneration({ root: '/repo', call })
    const next = advanceGeneration(generation, { root: '/repo', call })
    assert.equal(next, generation)
    assert.equal(next.token, 0)
  })

  test('a repository or caller change issues the next token', () => {
    const call = caller()
    let generation = initialGeneration({ root: '/repo', call })
    generation = advanceGeneration(generation, { root: '/other', call })
    assert.equal(generation.token, 1)
    generation = advanceGeneration(generation, { root: '/other', call: caller() })
    assert.equal(generation.token, 2)
  })

  test('A -> B -> A never revives the first generation', () => {
    const call = caller()
    const first = initialGeneration({ root: '/a', call })
    const second = advanceGeneration(first, { root: '/b', call })
    const third = advanceGeneration(second, { root: '/a', call })
    assert.notEqual(third.token, first.token)
    assert.equal(third.token, 2)
  })
})
