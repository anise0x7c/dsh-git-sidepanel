/**
 * The route-admission fallback used on a 0.2.2 Host.
 *
 * These are pure connection-service contracts: no HTTP, DOM or Git process.
 */

import assert from 'node:assert/strict'
import { IncomingMessage } from 'node:http'
import { Socket } from 'node:net'
import { describe, test } from 'node:test'
import { requestAdmissionRejection } from '../../src/host/admission.ts'
import type { ConnectionService } from '../../src/host/context.ts'

/**
 * Build a real `IncomingMessage` without a listening server.
 * @returns a request Connection can inspect.
 */
function request(): IncomingMessage {
  return new IncomingMessage(new Socket())
}

describe('requestAdmissionRejection', () => {
  test('does not consult Connection when the Host already passed a Peer', () => {
    let calls = 0
    const connection: ConnectionService = {
      requestRejection() {
        calls += 1
        return 401
      },
      admit() {
        calls += 1
        return { rejection: 401 }
      },
    }
    assert.equal(requestAdmissionRejection(connection, request(), {}), undefined)
    assert.equal(calls, 0)
  })

  test('keeps the fence-only gate when no Connection service exists', () => {
    assert.equal(requestAdmissionRejection(undefined, request(), undefined), undefined)
  })

  test('returns the 0.2.2 requestRejection status', () => {
    const connection: ConnectionService = { requestRejection: () => 401 }
    assert.equal(requestAdmissionRejection(connection, request(), undefined), 401)
  })

  test('prefers requestRejection when both entry points exist', () => {
    let admitted = 0
    const connection: ConnectionService = {
      requestRejection: () => 403,
      admit() {
        admitted += 1
        return { peer: {} }
      },
    }
    assert.equal(requestAdmissionRejection(connection, request(), undefined), 403)
    assert.equal(admitted, 0)
  })

  test('falls back to admit and returns its rejection', () => {
    const connection: ConnectionService = { admit: () => ({ rejection: 403 }) }
    assert.equal(requestAdmissionRejection(connection, request(), undefined), 403)
  })

  test('keeps an unavailable credential service refusal', () => {
    const connection: ConnectionService = { admit: () => ({ rejection: 503 }) }
    assert.equal(requestAdmissionRejection(connection, request(), undefined), 503)
  })

  test('admits when admit returns a Peer', () => {
    const connection: ConnectionService = { admit: () => ({ peer: {} }) }
    assert.equal(requestAdmissionRejection(connection, request(), undefined), undefined)
  })

  test('fails closed when Connection throws', () => {
    const connection: ConnectionService = {
      requestRejection() {
        throw new Error('credential store unavailable')
      },
    }
    assert.equal(requestAdmissionRejection(connection, request(), undefined), 403)
  })

  test('fails closed when Connection exposes neither entry point', () => {
    assert.equal(requestAdmissionRejection({}, request(), undefined), 403)
  })
})
