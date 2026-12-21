/**
 * Lifecycle contract of the real ReactDOM/DOM test harness: disposal unmounts
 * the React root, removes the mount container, runs effect cleanups (including
 * when one throws), restores timers/fetch and puts every DOM global back, and a
 * repeated dispose has no further side effects.
 */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import * as React from 'react'
import { createHarness } from '../support/react-harness.ts'
import type { FetchResponseLike, TestComponent, TestHarness } from '../support/types.ts'

/** Global names the harness installs or replaces for one mount. */
const HARNESS_GLOBALS = [
  'window',
  'document',
  'HTMLElement',
  'Element',
  'Event',
  'navigator',
  'localStorage',
  'getComputedStyle',
  'setTimeout',
  'clearTimeout',
  'setInterval',
  'clearInterval',
  'fetch',
] as const

/** Snapshot of the descriptors a test expects disposal to restore. */
function snapshotGlobals(): Record<string, PropertyDescriptor | undefined> {
  const result: Record<string, PropertyDescriptor | undefined> = {}
  for (const name of HARNESS_GLOBALS) {
    result[name] = Object.getOwnPropertyDescriptor(globalThis, name)
  }
  return result
}

/** Assert every listed global descriptor is back to its saved state. */
function assertGlobalsRestored(before: Record<string, PropertyDescriptor | undefined>): void {
  for (const name of HARNESS_GLOBALS) {
    assert.deepEqual(
      Object.getOwnPropertyDescriptor(globalThis, name),
      before[name],
      `${name} is restored after disposal`,
    )
  }
}

/** Props of the lifecycle probe rendered in the disposal test. */
interface LifecycleProbeProps {
  readonly onKeydown: () => void
  readonly onCleanup: () => void
  readonly onTimeout: () => void
}

/** A component with a document listener and a deterministic timeout update. */
function LifecycleProbe(props: LifecycleProbeProps): React.ReactElement {
  const [count, setCount] = React.useState(0)
  React.useEffect(() => {
    const onKeyDown = (): void => {
      props.onKeydown()
    }
    document.addEventListener('keydown', onKeyDown)
    return () => {
      props.onCleanup()
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [props])
  return React.createElement(
    'button',
    {
      type: 'button',
      onClick: () => {
        setTimeout(() => {
          props.onTimeout()
          setCount((value) => value + 1)
        }, 10)
      },
    },
    `count:${count}`,
  )
}

/** Props of the component whose first effect cleanup throws. */
interface ThrowingCleanupProbeProps {
  readonly onLaterCleanup: () => void
}

/** A component whose first cleanup throws and whose second still runs. */
function ThrowingCleanupProbe(props: ThrowingCleanupProbeProps): React.ReactElement {
  React.useEffect(
    () => () => {
      throw new Error('cleanup boom')
    },
    [],
  )
  React.useEffect(
    () => () => {
      props.onLaterCleanup()
    },
    [props.onLaterCleanup],
  )
  return React.createElement('div', null, 'mounted')
}

/** A fetch double the harness lifecycle tests never call. */
async function unusedFetch(): Promise<FetchResponseLike> {
  throw new Error('the lifecycle test never calls fetch')
}

test('dispose unmounts the root, removes listeners and restores timer, fetch and DOM globals', async () => {
  const before = snapshotGlobals()
  const harness: TestHarness = createHarness({
    fetch: unusedFetch,
    component: null,
    props: {},
  })
  let keydownEvents = 0
  let cleanups = 0
  let timeoutRuns = 0
  harness.setComponent(LifecycleProbe as unknown as TestComponent, {
    onKeydown: () => {
      keydownEvents += 1
    },
    onCleanup: () => {
      cleanups += 1
    },
    onTimeout: () => {
      timeoutRuns += 1
    },
  })
  try {
    await harness.render()
    const doc = globalThis.document
    const [button] = harness.findAll((element) => element.type === 'button')
    assert.ok(button, 'the component rendered through ReactDOM')
    assert.equal(typeof globalThis.window, 'object', 'the harness owns a real window')
    assert.equal(typeof globalThis.document, 'object', 'the harness owns a real document')
    assert.ok(doc.querySelector('[data-test-harness]'), 'the mount container is in the DOM')
    assert.notEqual(globalThis.fetch, before.fetch?.value, 'the fetch double is installed')

    harness.act(() => {
      doc.body.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'x', bubbles: true, cancelable: true }),
      )
    })
    assert.equal(keydownEvents, 1, 'the component listens on the real document')

    harness.click(button)
    assert.equal(timeoutRuns, 0, 'the timeout waits for runTimeouts')
    harness.runTimeouts()
    await harness.flush()
    assert.equal(timeoutRuns, 1)
    assert.equal(harness.text(), 'count:1', 'the timeout update renders through ReactDOM')

    await harness.dispose()
    assert.equal(cleanups, 1, 'unmount runs the effect cleanup')
    assert.equal(doc.querySelector('[data-test-harness]'), null, 'the container is removed')
    assert.equal(harness.activeElement(), null, 'focus falls back to the document body')
  } finally {
    await harness.dispose().catch(() => {})
  }
  assertGlobalsRestored(before)

  await harness.dispose()
  assert.equal(cleanups, 1, 'a repeated dispose has no cleanup side effect')
  assertGlobalsRestored(before)
})

test('dispose reports a throwing cleanup, still restores globals and removes the root', async () => {
  const before = snapshotGlobals()
  const harness = createHarness({
    fetch: unusedFetch,
    component: null,
    props: {},
  })
  let laterCleanups = 0
  harness.setComponent(ThrowingCleanupProbe as unknown as TestComponent, {
    onLaterCleanup: () => {
      laterCleanups += 1
    },
  })
  try {
    await harness.render()
    const doc = globalThis.document
    assert.ok(doc.querySelector('[data-test-harness]'))
    await assert.rejects(harness.dispose(), (error: unknown) => {
      assert.ok(error instanceof AggregateError, 'cleanup failures are aggregated')
      assert.equal(error.errors.length, 1)
      assert.match(String(error.errors[0]), /cleanup boom/)
      return true
    })
    assert.equal(laterCleanups, 1, 'a failing cleanup does not skip the later one')
    assert.equal(doc.querySelector('[data-test-harness]'), null, 'the root is still removed')
  } finally {
    await harness.dispose().catch(() => {})
  }
  assertGlobalsRestored(before)

  await harness.dispose()
  assert.equal(laterCleanups, 1, 'a repeated dispose after a reported failure is inert')
  assertGlobalsRestored(before)
})
