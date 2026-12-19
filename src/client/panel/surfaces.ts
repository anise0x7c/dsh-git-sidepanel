/** The locally drawn menus that share an opening slot. */
export type PanelMenuKind = 'branch' | 'commit' | 'remote' | 'repository' | 'toolbar' | 'workspace'

/** One independent menu, operation prompt, and covering card. */
export interface PanelSurfaces<Prompt extends { readonly kind: string }, Commit, Channel> {
  readonly menu: PanelMenuKind | null
  readonly prompt: Prompt | null
  readonly card:
    | { readonly kind: 'details'; readonly commit: Commit }
    | { readonly kind: 'output' }
    | null
  readonly channel: Channel
  readonly remoteIntent: symbol | null
}

/** Events shared by the entry points that open and close panel surfaces. */
export type SurfaceEvent<Prompt extends { readonly kind: string }, Commit, Channel> =
  | { readonly type: 'toggle-menu'; readonly menu: PanelMenuKind }
  | { readonly type: 'close-menu'; readonly menu: PanelMenuKind }
  | { readonly type: 'open-prompt'; readonly prompt: Prompt }
  | { readonly type: 'update-prompt'; readonly prompt: Prompt }
  | { readonly type: 'close-prompt'; readonly kind: Prompt['kind'] }
  | { readonly type: 'prepare-commit' }
  | { readonly type: 'prepare-remote' }
  | { readonly type: 'start-remote'; readonly intent: symbol }
  | { readonly type: 'finish-remote'; readonly intent: symbol }
  | { readonly type: 'retire-remote' }
  | { readonly type: 'show-output' }
  | { readonly type: 'select-output-channel'; readonly channel: Channel }
  | { readonly type: 'show-details'; readonly commit: Commit }
  | { readonly type: 'close-card'; readonly kind: 'details' | 'output' }
  | { readonly type: 'reset'; readonly keepMenu?: PanelMenuKind }

/** Change only the surfaces owned by an event; no DOM, React or requests. */
export function transitionSurfaces<Prompt extends { readonly kind: string }, Commit, Channel>(
  current: PanelSurfaces<Prompt, Commit, Channel>,
  event: SurfaceEvent<Prompt, Commit, Channel>,
): PanelSurfaces<Prompt, Commit, Channel> {
  switch (event.type) {
    case 'toggle-menu':
      return { ...current, menu: current.menu === event.menu ? null : event.menu }
    case 'close-menu':
      return current.menu === event.menu ? { ...current, menu: null } : current
    case 'open-prompt':
      return { ...current, prompt: event.prompt, remoteIntent: null }
    case 'update-prompt':
      return current.prompt?.kind === event.prompt.kind
        ? { ...current, prompt: event.prompt }
        : current
    case 'close-prompt':
      return current.prompt?.kind === event.kind ? { ...current, prompt: null } : current
    case 'prepare-commit':
      return {
        ...current,
        menu: current.menu === 'commit' ? null : current.menu,
        prompt: null,
        remoteIntent: null,
      }
    case 'prepare-remote':
      return {
        ...current,
        menu: current.menu === 'branch' || current.menu === 'remote' ? null : current.menu,
        prompt: null,
        remoteIntent: null,
      }
    case 'start-remote':
      return {
        ...transitionSurfaces(current, { type: 'prepare-remote' }),
        remoteIntent: event.intent,
      }
    case 'finish-remote':
      return current.remoteIntent === event.intent ? { ...current, remoteIntent: null } : current
    case 'retire-remote':
      return current.remoteIntent === null ? current : { ...current, remoteIntent: null }
    case 'show-output':
      return { ...current, menu: null, prompt: null, card: { kind: 'output' }, remoteIntent: null }
    case 'select-output-channel':
      return current.card?.kind === 'output' && current.channel !== event.channel
        ? { ...current, channel: event.channel }
        : current
    case 'show-details':
      return { ...current, card: { kind: 'details', commit: event.commit } }
    case 'close-card':
      return current.card?.kind === event.kind ? { ...current, card: null } : current
    case 'reset': {
      const card = current.card?.kind === 'output' ? current.card : null
      const menu =
        event.keepMenu !== undefined && current.menu === event.keepMenu ? current.menu : null
      return current.menu === menu &&
        current.prompt === null &&
        current.card === card &&
        current.remoteIntent === null
        ? current
        : { ...current, menu, prompt: null, card, remoteIntent: null }
    }
  }
}
