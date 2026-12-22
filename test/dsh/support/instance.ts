/**
 * Playwright-friendly wrappers around the real-DSH instance API.
 */
import {
  type DshTestConfig,
  DshTestConfigError,
  resolveDshTestConfig,
} from '../../../scripts/dsh-test/config.ts'
import {
  type CreateSessionOptions,
  DshTestInstance,
  DshTestInstanceError,
  type HealthBody,
  type HttpResult,
  type PluginEnvelope,
  type PluginInventoryEntry,
  type PluginInventorySnapshot,
  type RawRequestInit,
  type RemoteEnvelope,
  type SessionCreateValue,
  type StartDshOptions,
  startDsh,
  type WorkspaceCreateValue,
} from '../../../scripts/dsh-test/instance.ts'

export {
  type CreateSessionOptions,
  type DshTestConfig,
  DshTestConfigError,
  DshTestInstance,
  DshTestInstanceError,
  type HealthBody,
  type HttpResult,
  type PluginEnvelope,
  type PluginInventoryEntry,
  type PluginInventorySnapshot,
  type RawRequestInit,
  type RemoteEnvelope,
  resolveDshTestConfig,
  type SessionCreateValue,
  type StartDshOptions,
  startDsh,
  type WorkspaceCreateValue,
}

/**
 * Start one real DSH instance, run the callback, and always stop the instance.
 * @param callback - test body receiving the running instance.
 * @param options - instance startup options.
 * @returns the callback's result.
 */
export async function withDsh<T>(
  callback: (instance: DshTestInstance) => Promise<T>,
  options: StartDshOptions = {},
): Promise<T> {
  const instance = await startDsh(options)
  try {
    return await callback(instance)
  } finally {
    await instance.stop()
  }
}
