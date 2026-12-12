/**
 * Registered model routes the settings page offers for a custom route.
 *
 * The model service advertises its providers and, per provider, the models an
 * adapter lists. Both calls are optional here: a Host whose service cannot
 * list them answers with no providers, and the page falls back to typed ids.
 * One provider that never answers must not hold the page's list open, so each
 * model read shares one bounded deadline and the answer carries the providers
 * that listed in time. Nothing is read from a repository and no model is
 * called.
 */
import type {
  AiCommitModelInfo,
  AiCommitModelsResult,
  AiCommitProviderInfo,
} from '../shared/git.ts'
import type { HostContext } from './context.ts'

/** Providers one answer carries. */
const PROVIDER_CAP = 50
/** Models one provider may carry. */
const MODEL_CAP = 200
/** Time the whole listing may take before the remaining providers are skipped. */
export const AI_COMMIT_MODELS_TIMEOUT_MS = 5_000

/**
 * Read one advertised model, keeping only the fields the page shows.
 * @param value - entry the model service returned.
 * @returns the model, or undefined when it carries no usable id.
 */
function modelOf(value: unknown): AiCommitModelInfo | undefined {
  if (value === null || typeof value !== 'object') return undefined
  const candidate = value as { readonly id?: unknown; readonly name?: unknown }
  if (typeof candidate.id !== 'string' || candidate.id === '') return undefined
  return {
    id: candidate.id,
    name:
      typeof candidate.name === 'string' && candidate.name !== '' ? candidate.name : candidate.id,
  }
}

/**
 * Wait for one model list, giving up at the deadline.
 * @param list - starts the service's model listing.
 * @param deadline - `Date.now()` value the answer must beat.
 * @returns the listed models, or an empty list on failure or timeout.
 */
async function modelsBefore(
  list: () => Promise<readonly unknown[]>,
  deadline: number,
): Promise<readonly unknown[]> {
  const remaining = deadline - Date.now()
  if (remaining <= 0) return []
  let listing: Promise<readonly unknown[]>
  try {
    listing = list()
  } catch {
    // A service that refuses the call outright answers like one that failed.
    return []
  }
  let timer: ReturnType<typeof setTimeout> | undefined
  const expiry = new Promise<readonly unknown[]>((resolve) => {
    timer = setTimeout(() => resolve([]), remaining)
  })
  try {
    return await Promise.race([listing, expiry])
  } catch {
    // A provider that cannot list its models still offers a typed route.
    return []
  } finally {
    if (timer !== undefined) clearTimeout(timer)
  }
}

/**
 * List the providers and models the Host advertises.
 * @param ctx - Host context.
 * @param timeoutMs - time the whole listing may take.
 * @returns one entry per registered provider; empty when none can be listed.
 */
export async function listAiCommitModels(
  ctx: HostContext,
  timeoutMs: number = AI_COMMIT_MODELS_TIMEOUT_MS,
): Promise<AiCommitModelsResult> {
  const llm = ctx.get('llm')
  const listModels = llm?.listModels
  if (
    llm === undefined ||
    typeof llm.listProviders !== 'function' ||
    typeof listModels !== 'function'
  ) {
    return { providers: [] }
  }
  let providers: readonly unknown[]
  try {
    providers = llm.listProviders()
  } catch {
    return { providers: [] }
  }
  const deadline = Date.now() + timeoutMs
  const result: AiCommitProviderInfo[] = []
  for (const value of providers.slice(0, PROVIDER_CAP)) {
    if (value === null || typeof value !== 'object') continue
    const candidate = value as { readonly id?: unknown; readonly name?: unknown }
    if (typeof candidate.id !== 'string' || candidate.id === '') continue
    const id = candidate.id
    const models = await modelsBefore(() => listModels.call(llm, id), deadline)
    result.push({
      id,
      name: typeof candidate.name === 'string' && candidate.name !== '' ? candidate.name : id,
      models: models
        .slice(0, MODEL_CAP)
        .map(modelOf)
        .filter((model): model is AiCommitModelInfo => model !== undefined),
    })
  }
  return { providers: result }
}
