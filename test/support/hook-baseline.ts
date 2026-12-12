/**
 * Ratchet baselines of the hook governance gate.
 *
 * The default limits below apply to every panel hook module. A module that
 * already exceeds one when the gate lands records its measured value here, so
 * the gate fails on growth but not on the existing shape. Baselines may only
 * shrink: lower a number after a refactor, and delete the entry once the module
 * fits the default limit (the architecture test enforces both).
 */

/** Virtual path of the module that owns the shared async guards. */
export const GUARDS_MODULE = 'src/client/panel/hooks/guards.ts'

/** Default limits every panel hook module must satisfy. */
export const HOOK_LIMITS = {
  /** Authored lines of one hook module. */
  moduleLines: 300,
  /** Lines of one function-like declaration. */
  functionLines: 150,
  /** Top-level members of the object a `use*` hook returns. */
  returnMembers: 12,
} as const

/** Recorded module line counts of the modules over {@link HOOK_LIMITS}. */
export const HOOK_MODULE_LINES: Readonly<Record<string, number>> = {
  'src/client/panel/hooks/useChangeActions.ts': 353,
}

/** Recorded longest-function line counts of the modules over {@link HOOK_LIMITS}. */
export const HOOK_FUNCTION_LINES: Readonly<Record<string, number>> = {
  'src/client/panel/hooks/useChangeActions.ts': 227,
  'src/client/panel/hooks/useMenuCommands.ts': 157,
}

/** Recorded widest-return member counts of the hooks over {@link HOOK_LIMITS}. */
export const HOOK_RETURN_MEMBERS: Readonly<Record<string, number>> = {
  'src/client/panel/hooks/useChangeActions.ts': 13,
  'src/client/panel/hooks/usePanelSurfaces.ts': 20,
  'src/client/panel/hooks/useRemoteActions.ts': 21,
}

/**
 * Hook modules allowed to read `mounted` directly. Every other hook takes it
 * from {@link GUARDS_MODULE}. Entries may only be removed: a module that reads
 * `mounted` no more belongs here, and a new module may not join the list.
 */
export const MOUNTED_EXCEPTIONS: readonly string[] = [
  GUARDS_MODULE,
  'src/client/panel/hooks/useChangeActions.ts',
  'src/client/panel/hooks/useLiveUpdates.ts',
  'src/client/panel/hooks/useRepoStatus.ts',
]

/** Direct `use*` calls the panel assembly entry may make. */
export const PANEL_ASSEMBLY_CALLS = 22
