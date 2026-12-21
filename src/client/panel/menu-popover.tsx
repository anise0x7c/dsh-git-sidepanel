/**
 * Shared plumbing for the panel's own dropdown menus.
 *
 * One trigger/popup pair (`MoreActionsMenu`) serves the branch toolbar, the
 * commit graph header and the Workspace header, and the toolbar picker and
 * commit action menu share the row primitives and the dismissal rule. The
 * wrapper and popup classes stay unchanged, so the stylesheet and the rendered
 * UI tests keep addressing the same markup.
 */

import * as React from 'react'
import { useEffect, useLayoutEffect, useRef } from 'react'
import { CheckIcon, ChevronDownIcon, MoreIcon } from '../icons.tsx'
import { menuAnchor } from '../menu/anchor.ts'
import controls from '../styles/controls.module.css'
import { cx } from '../styles/cx.ts'
import menus from '../styles/menus.module.css'
import type { LocaleBinder } from '../types/dsh.ts'
import { registerMenuOrigin } from './focus-origin.ts'

const menuEscapeKeys = new WeakSet<KeyboardEvent>()

/** Whether a panel dropdown already handled this key without consuming it. */
export function isMenuEscape(event: KeyboardEvent): boolean {
  return menuEscapeKeys.has(event)
}

/**
 * Flatten nested children arrays into the direct child list.
 * @param children - one node, an array, or undefined.
 * @returns the flattened child list.
 */
function flatChildren(children: React.ReactNode): React.ReactNode[] {
  if (children === undefined || children === null || typeof children === 'boolean') return []
  if (Array.isArray(children)) return children.flatMap((child) => flatChildren(child))
  return [children]
}

/** Whether a keyboard event belongs to an in-progress IME composition. */
function isComposingKey(event: React.KeyboardEvent<HTMLElement>): boolean {
  return event.nativeEvent?.isComposing === true || event.keyCode === 229
}

/** The currently focusable menu rows, in DOM order. */
function menuItems(menu: HTMLElement): HTMLElement[] {
  return Array.from(
    menu.querySelectorAll<HTMLElement>('[role="menuitem"], [role="menuitemradio"]'),
  ).filter(
    (item) =>
      !(item as HTMLButtonElement).disabled && item.getAttribute('aria-disabled') !== 'true',
  )
}

/** A menu row's visible label, normalized for case-insensitive type-ahead. */
function menuLabel(item: HTMLElement): string {
  return (item.textContent ?? '').replace(/\s+/g, ' ').trim().toLowerCase()
}

/** Trigger a disclosure row's click handler without simulating a key press. */
function activateControl(control: HTMLElement): void {
  if (control instanceof HTMLButtonElement) control.click()
}

/** The disclosure row that owns one in-place group, when it is the group's previous sibling. */
function groupDisclosure(group: Element): HTMLElement | null {
  const previous = group.previousElementSibling
  return previous instanceof HTMLElement &&
    previous.getAttribute('role') === 'menuitem' &&
    previous.hasAttribute('aria-expanded')
    ? previous
    : null
}

/** Options of the shared menu dismissal. */
export interface MenuDismissOptions {
  /** Whether the menu is open, so the listeners run only then. */
  readonly open: boolean
  /** Wrapper that holds the trigger and the popup. */
  readonly wrapRef: React.RefObject<HTMLElement | null>
  /** Close the menu. */
  readonly onClose: () => void
  /** Control that receives focus again when `Escape` closes the menu. */
  readonly focusRef?: React.RefObject<HTMLElement | null>
}

/**
 * Dismiss a menu on an outside pointer press or `Escape`.
 * @param options - open state, wrapper, close callback and focus target.
 */
export function useMenuDismiss(options: MenuDismissOptions): void {
  const { open, wrapRef, onClose, focusRef } = options
  useEffect(() => {
    if (!open) return undefined
    const onPointerDown = (event: PointerEvent): void => {
      const wrap = wrapRef.current
      if (
        wrap !== null &&
        typeof Node !== 'undefined' &&
        event.target instanceof Node &&
        wrap.contains(event.target)
      )
        return
      onClose()
    }
    const onKeyDown = (event: KeyboardEvent): void => {
      // Escape only closes the menu; the host still sees the key.
      if (event.key !== 'Escape') return
      menuEscapeKeys.add(event)
      onClose()
      focusRef?.current?.focus()
    }
    document.addEventListener('pointerdown', onPointerDown, true)
    document.addEventListener('keydown', onKeyDown, true)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true)
      document.removeEventListener('keydown', onKeyDown, true)
    }
  }, [open, wrapRef, onClose, focusRef])
}

/** Props of the menu popup surface. */
export interface MenuSurfaceProps {
  /** Accessible name of the popup. */
  readonly label: string
  /** Align the popup to the wrapper's trailing edge. */
  readonly alignEnd?: boolean
  /** Extra resolved class names, such as the commit menu's width modifier. */
  readonly className?: string
  /** Position overrides for a popup that escapes a scrolling pane. */
  readonly style?: React.CSSProperties
  /** Trigger that owns the menu, used as the prompt's focus origin. */
  readonly returnFocusRef?: React.RefObject<HTMLElement | null>
  /** Rendered rows. */
  readonly children?: React.ReactNode
}

/**
 * Render the popup surface around a menu's rows.
 * @param props - surface props.
 * @returns the popup element.
 */
export function MenuSurface(props: MenuSurfaceProps): React.ReactElement {
  const surface = useRef<HTMLDivElement | null>(null)
  const typeahead = useRef({ text: '', at: 0 })
  const returnFocusRef = props.returnFocusRef
  useLayoutEffect(() => {
    const menu = surface.current
    if (menu === null) return
    const first = menuItems(menu)[0]
    ;(first ?? menu).focus()
  }, [])
  useLayoutEffect(() => {
    const menu = surface.current
    if (menu === null || returnFocusRef === undefined) return undefined
    return registerMenuOrigin(menu, () => returnFocusRef.current)
  }, [returnFocusRef])
  const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>): void => {
    if (isComposingKey(event)) return
    const menu = surface.current
    if (menu === null) return
    const key = event.key
    if (key === 'ArrowDown' || key === 'ArrowUp' || key === 'Home' || key === 'End') {
      if (event.ctrlKey || event.metaKey || event.altKey) return
      event.preventDefault()
      event.stopPropagation()
      typeahead.current = { text: '', at: 0 }
      const items = menuItems(menu)
      if (items.length === 0) return
      const active = document.activeElement
      const current = active instanceof HTMLElement ? items.indexOf(active) : -1
      let next: number
      if (key === 'Home') next = 0
      else if (key === 'End') next = items.length - 1
      else if (key === 'ArrowDown') next = current < 0 ? 0 : (current + 1) % items.length
      else next = current < 0 ? items.length - 1 : (current - 1 + items.length) % items.length
      items[next]?.focus()
      return
    }
    if (key === 'ArrowRight' || key === 'ArrowLeft') {
      if (event.ctrlKey || event.metaKey || event.altKey) return
      const target = event.target instanceof Element ? event.target : null
      if (target === null) return
      typeahead.current = { text: '', at: 0 }
      const disclosure = target.closest<HTMLElement>('[role="menuitem"][aria-expanded]')
      if (key === 'ArrowRight') {
        if (disclosure === null || disclosure.getAttribute('aria-expanded') !== 'false') return
        event.preventDefault()
        event.stopPropagation()
        activateControl(disclosure)
        disclosure.focus()
        return
      }
      if (disclosure !== null) {
        if (disclosure.getAttribute('aria-expanded') === 'true') {
          event.preventDefault()
          event.stopPropagation()
          activateControl(disclosure)
          disclosure.focus()
          return
        }
        const group = disclosure.closest('[role="group"]')
        const owner = group === null ? null : groupDisclosure(group)
        if (owner === null) return
        event.preventDefault()
        event.stopPropagation()
        activateControl(owner)
        owner.focus()
        return
      }
      const group = target.closest('[role="group"]')
      const owner = group === null ? null : groupDisclosure(group)
      if (owner === null) return
      event.preventDefault()
      event.stopPropagation()
      activateControl(owner)
      owner.focus()
      return
    }
    if (key.length === 1 && key !== ' ' && !event.ctrlKey && !event.metaKey && !event.altKey) {
      const now = Date.now()
      const state = typeahead.current
      if (now - state.at > 500) state.text = ''
      const continuing = state.text !== ''
      const char = key.toLowerCase()
      const repeated = state.text === char
      state.text = repeated ? char : state.text + char
      state.at = now
      const items = menuItems(menu)
      if (items.length === 0) return
      event.preventDefault()
      event.stopPropagation()
      const active = document.activeElement
      const current = active instanceof HTMLElement ? items.indexOf(active) : -1
      const currentItem = current < 0 ? undefined : items[current]
      if (
        !repeated &&
        continuing &&
        currentItem !== undefined &&
        menuLabel(currentItem).startsWith(state.text)
      )
        return
      const start = current < 0 ? 0 : current + 1
      for (let step = 0; step < items.length; step += 1) {
        const item = items[(start + step) % items.length]
        if (item !== undefined && menuLabel(item).startsWith(state.text)) {
          item.focus()
          return
        }
      }
    }
  }
  return (
    <div
      ref={surface}
      className={cx(menus.menu, props.alignEnd === true && menus.menuEnd, props.className)}
      role='menu'
      aria-label={props.label}
      tabIndex={-1}
      onKeyDown={onKeyDown}
      {...(props.style === undefined ? {} : { style: props.style })}
    >
      {...flatChildren(props.children)}
    </div>
  )
}

/** Props of one menu row. */
export interface MenuItemProps {
  /** Visible row text. */
  readonly label: string
  /** Checked state; turns the row into a radio choice when defined. */
  readonly checked?: boolean
  /** Leading glyph, or the check glyph when `checked` is true. */
  readonly check?: React.ReactNode
  /** Disable the row. */
  readonly disabled?: boolean
  /** Tooltip. */
  readonly title?: string
  /** Action id read by the commit menu's tests. */
  readonly dataAction?: string
  /** Run the row's command. */
  readonly onSelect: () => void
}

/**
 * Render one menu row.
 * @param props - row props.
 * @returns the row button.
 */
export function MenuItem(props: MenuItemProps): React.ReactElement {
  const radio = props.checked !== undefined
  const hasCheck = radio || props.check !== undefined
  const check = props.check ?? (props.checked === true ? <CheckIcon size={12} /> : null)
  return (
    <button
      type='button'
      className={menus.menuItem}
      role={radio ? 'menuitemradio' : 'menuitem'}
      {...(radio ? { 'aria-checked': props.checked === true } : {})}
      {...(props.dataAction === undefined ? {} : { 'data-action': props.dataAction })}
      {...(props.title === undefined ? {} : { title: props.title })}
      disabled={props.disabled === true}
      onClick={() => {
        // A browser never delivers the click of a disabled button; keeping the
        // same rule here makes the row inert for every caller, including the
        // rendered-UI harness that invokes handlers directly.
        if (props.disabled !== true) props.onSelect()
      }}
    >
      {hasCheck ? <span className={menus.menuCheck}>{check}</span> : null}
      <span className={menus.menuLabel}>{props.label}</span>
    </button>
  )
}

/** Props of a menu row that expands a group in place. */
export interface MenuDisclosureProps {
  /** Visible row text. */
  readonly label: string
  /** Whether the group below is expanded. */
  readonly expanded: boolean
  /** Expand or collapse the group. */
  readonly onToggle: () => void
}

/**
 * Render a disclosure row with its caret.
 * @param props - disclosure props.
 * @returns the disclosure button.
 */
export function MenuDisclosure(props: MenuDisclosureProps): React.ReactElement {
  return (
    <button
      type='button'
      role='menuitem'
      className={cx(menus.menuItem, menus.menuDisclosure)}
      aria-expanded={props.expanded}
      onClick={(event: React.MouseEvent<HTMLButtonElement>) => {
        event.stopPropagation()
        props.onToggle()
      }}
    >
      <span className={menus.menuLabel}>{props.label}</span>
      <ChevronDownIcon size={12} className={cx(menus.menuCaret)} />
    </button>
  )
}

/** Props of a group nested below a disclosure row. */
export interface MenuGroupProps {
  /** Accessible group name; normally the disclosure's label. */
  readonly label: string
  /** Group rows. */
  readonly children?: React.ReactNode
}

/**
 * Render an in-place group of rows.
 * @param props - group props.
 * @returns the group element.
 */
export function MenuGroup(props: MenuGroupProps): React.ReactElement {
  return (
    // biome-ignore lint/a11y/useSemanticElements: the group stays inside the popup's menu surface.
    <div className={menus.menuGroup} role='group' aria-label={props.label}>
      {...flatChildren(props.children)}
    </div>
  )
}

/**
 * Render a separator between menu sections.
 * @returns the separator element.
 */
export function MenuSeparator(): React.ReactElement {
  // biome-ignore lint/a11y/useSemanticElements: the separator keeps the popup's existing markup.
  return <div className={menus.menuSeparator} role='separator' />
}

/** Props of a non-interactive menu note. */
export interface MenuNoteProps {
  /** Note content, such as a loading or failure message. */
  readonly children?: React.ReactNode
}

/**
 * Render a non-interactive note inside a menu.
 * @param props - note props.
 * @returns the note element.
 */
export function MenuNote(props: MenuNoteProps): React.ReactElement {
  return <div className={menus.menuNote}>{...flatChildren(props.children)}</div>
}

/** Props of the shared More actions trigger and popup. */
export interface MoreActionsMenuProps {
  /** Locale binder. */
  readonly t: LocaleBinder
  /** Whether the popup is open. */
  readonly open: boolean
  /** Open or close the popup. */
  readonly onOpenChange: (open: boolean) => void
  /** Wrapper class that positions the popup for its surface. */
  readonly wrapClassName: string
  /** Extra resolved popup classes, such as the panel and SCM width modifiers. */
  readonly menuClassName?: string
  /** Extra resolved classes for the trigger, such as the compact row action. */
  readonly triggerClassName?: string
  /** Trigger and popup name; defaults to the shared More actions label. */
  readonly triggerLabel?: string
  /** Disable the trigger and close the popup while it is disabled. */
  readonly disabled?: boolean
  /** Tab order position of the trigger; omitted keeps the native button order. */
  readonly tabIndex?: number
  /** Receives the trigger element, for callers that restore focus themselves. */
  readonly triggerRef?: React.MutableRefObject<HTMLButtonElement | null>
  /** Menu rows; the popup itself belongs to this component. */
  readonly children?: React.ReactNode
  /** Anchor the popup to the viewport so a scrolling pane cannot clip it. */
  readonly floating?: boolean
}

/**
 * Render the More actions trigger and its popup.
 * @param props - trigger and menu props.
 * @returns the wrapper holding the trigger and, while open, the popup.
 */
export function MoreActionsMenu(props: MoreActionsMenuProps): React.ReactElement {
  const t = props.t
  const label = props.triggerLabel ?? t('menu.more')
  const wrap = useRef<HTMLDivElement | null>(null)
  const trigger = useRef<HTMLButtonElement | null>(null)
  const disabled = props.disabled === true
  const floating = props.floating === true
  useMenuDismiss({
    open: props.open,
    wrapRef: wrap,
    onClose: () => props.onOpenChange(false),
    focusRef: trigger,
  })
  useEffect(() => {
    // A trigger that becomes unavailable must not leave its popup open.
    if (disabled && props.open) props.onOpenChange(false)
  }, [disabled, props.open, props.onOpenChange])
  useEffect(() => {
    if (!floating || !props.open) return undefined
    if (typeof window === 'undefined' || typeof document === 'undefined') return undefined
    if (typeof window.addEventListener !== 'function') return undefined
    const close = (): void => props.onOpenChange(false)
    const onScroll = (event: Event): void => {
      const target = event.target
      if (
        wrap.current !== null &&
        typeof Node !== 'undefined' &&
        target instanceof Node &&
        wrap.current.contains(target)
      )
        return
      close()
    }
    window.addEventListener('resize', close)
    document.addEventListener('scroll', onScroll, true)
    return () => {
      window.removeEventListener('resize', close)
      document.removeEventListener('scroll', onScroll, true)
    }
  }, [floating, props.open, props.onOpenChange])
  const floatingStyle = floating && props.open ? fixedMenuStyle(trigger.current) : undefined
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: the wrapper only stops its menu's Enter and Space from activating an enclosing row.
    <div
      className={props.wrapClassName}
      ref={wrap}
      onKeyDown={(event: React.KeyboardEvent<HTMLDivElement>) => {
        // A menu placed inside a clickable row owns its own Enter and Space
        // activation; only the row itself may switch on those keys.
        if (event.key === 'Enter' || event.key === ' ') event.stopPropagation()
      }}
    >
      <button
        type='button'
        className={cx(controls.iconBtn, props.triggerClassName)}
        aria-label={label}
        title={label}
        aria-haspopup='menu'
        aria-expanded={props.open}
        disabled={disabled}
        {...(props.tabIndex === undefined ? {} : { tabIndex: props.tabIndex })}
        ref={(node: HTMLButtonElement | null): void => {
          trigger.current = node
          if (props.triggerRef !== undefined) props.triggerRef.current = node
        }}
        onClick={(event: React.MouseEvent<HTMLButtonElement>) => {
          // The trigger can sit inside a clickable row; opening its menu must
          // not also activate the row behind it.
          event.stopPropagation()
          props.onOpenChange(!props.open)
        }}
      >
        <MoreIcon size={14} />
      </button>
      {props.open ? (
        <MenuSurface
          label={label}
          alignEnd
          returnFocusRef={trigger}
          {...(props.menuClassName === undefined ? {} : { className: props.menuClassName })}
          {...(floatingStyle === undefined ? {} : { style: floatingStyle })}
        >
          {props.children}
        </MenuSurface>
      ) : null}
    </div>
  )
}

/**
 * Anchor a popup to its trigger with viewport coordinates.
 * @param trigger - the popup's trigger, once rendered.
 * @returns fixed-position styles, or undefined when the trigger cannot be measured.
 */
function fixedMenuStyle(trigger: HTMLButtonElement | null): React.CSSProperties | undefined {
  if (
    trigger === null ||
    typeof trigger.getBoundingClientRect !== 'function' ||
    typeof window === 'undefined' ||
    !Number.isFinite(window.innerWidth) ||
    !Number.isFinite(window.innerHeight)
  )
    return undefined
  const rect = trigger.getBoundingClientRect()
  const anchor = menuAnchor(rect, { width: window.innerWidth, height: window.innerHeight })
  return anchor === undefined ? undefined : { position: 'fixed', left: 'auto', ...anchor }
}
