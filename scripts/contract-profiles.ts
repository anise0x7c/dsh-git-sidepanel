/**
 * The supported DSH contract profiles.
 *
 * Each profile pins the published DSH client registries, React/ReactDOM and
 * Zod a supported Host line supplies. `scripts/contract/<id>/` carries that
 * profile's `package.json` and `package-lock.json`; `prepare-contract.ts`
 * copies the templates into `.temp/dsh-contract/<id>` and installs exactly the
 * locked graph with `npm ci`.
 */

import { join } from 'node:path'

/** Supported published DSH line identifiers. */
export type ContractProfileId = '0.2.2' | '0.3'

/** One supported Host line and the versions its contract check exercises. */
export interface ContractProfile {
  readonly id: ContractProfileId
  /** Published version of both DSH client registries. */
  readonly dshVersion: string
  /** React the Host's page shell seeds. */
  readonly reactVersion: string
  /** ReactDOM matching the seeded React. */
  readonly reactDomVersion: string
  /** Zod version the Host's client registries resolve. */
  readonly zodVersion: string
}

/** Every profile the contract gate drives. */
export const CONTRACT_PROFILES: Readonly<Record<ContractProfileId, ContractProfile>> = {
  '0.2.2': {
    id: '0.2.2',
    dshVersion: '0.2.2-rc.5',
    reactVersion: '18.3.1',
    reactDomVersion: '18.3.1',
    zodVersion: '4.6.6',
  },
  '0.3': {
    id: '0.3',
    dshVersion: '0.3.0-rc.4',
    reactVersion: '19.3.1',
    reactDomVersion: '19.3.1',
    zodVersion: '4.6.6',
  },
}

/** Supported profile ids in ascending Host-line order. */
export const CONTRACT_PROFILE_IDS: readonly ContractProfileId[] = ['0.2.2', '0.3']

/** Profile used when the CLI omits `--profile`. */
export const DEFAULT_CONTRACT_PROFILE: ContractProfileId = '0.3'

/** Whether a value names one supported profile. */
export function isContractProfileId(value: string): value is ContractProfileId {
  return Object.hasOwn(CONTRACT_PROFILES, value)
}

/**
 * Resolve a profile id from an untrusted CLI value.
 * @param value - profile name, or undefined to use the fallback.
 * @param fallback - profile used when the value is absent.
 * @returns the matching profile definition.
 */
export function resolveContractProfile(
  value: string | undefined,
  fallback: ContractProfileId = DEFAULT_CONTRACT_PROFILE,
): ContractProfile {
  const id = value ?? fallback
  if (!isContractProfileId(id)) {
    throw new Error(
      `unknown contract profile "${id}"; supported profiles: ${CONTRACT_PROFILE_IDS.join(', ')}`,
    )
  }
  return CONTRACT_PROFILES[id]
}

/**
 * Root under the ignored scratch tree where one profile is installed.
 * @param workspace - repository root.
 * @param id - supported profile id.
 * @returns `.temp/dsh-contract/<id>` inside the workspace.
 */
export function contractRoot(workspace: string, id: ContractProfileId): string {
  return join(workspace, '.temp', 'dsh-contract', id)
}

/**
 * Committed template directory holding one profile's package and lock files.
 * @param workspace - repository root.
 * @param id - supported profile id.
 * @returns `scripts/contract/<id>` inside the workspace.
 */
export function contractTemplateDir(workspace: string, id: ContractProfileId): string {
  return join(workspace, 'scripts', 'contract', id)
}
