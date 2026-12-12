/**
 * Shared plumbing for the panel's own dropdown menus.
 *
 * One trigger/popup pair (`MoreActionsMenu`) serves the branch toolbar, the
 * commit graph header and the Workspace header, and the branch picker and
 * commit action menu share the row primitives and the dismissal rule. The
 * wrapper and popup classes stay unchanged, so the stylesheet and the rendered
 * UI tests keep addressing the same markup.
 */

import * as React from 'react'
import { useEffect, useRef } from 'react'
import { CheckIcon, ChevronDownIcon, MoreIcon } from '../icons.tsx'
import type { LocaleBinder } from '../types/dsh.ts'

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
  /** Extra class names, such as `dshgg-commitMenu`. */
  readonly className?: string
  /** Position overrides for a popup that escapes a scrolling pane. */
  readonly style?: React.CSSProperties
  /** Rendered rows. */
  readonly children?: React.ReactNode
}

/**
 * Render the popup surface around a menu's rows.
 * @param props - surface props.
 * @returns the popup element.
 */
export function MenuSurface(props: MenuSurfaceProps): React.ReactElement {
  const classes = ['dshgg-menu']
  if (props.alignEnd === true) classes.push('dshgg-menuEnd')
  if (props.className !== undefined) classes.push(props.className)
  return (
    <div
      className={classes.join(' ')}
      role='menu'
      aria-label={props.label}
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
      className='dshgg-menuItem'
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
      {hasCheck ? <span className='dshgg-menuCheck'>{check}</span> : null}
      <span className='dshgg-menuLabel'>{props.label}</span>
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
      className='dshgg-menuItem dshgg-menuDisclosure'
      aria-expanded={props.expanded}
      onClick={props.onToggle}
    >
      <span className='dshgg-menuLabel'>{props.label}</span>
      <ChevronDownIcon size={12} className='dshgg-menuCaret' />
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
    <div className='dshgg-menuGroup' role='group' aria-label={props.label}>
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
  return <div className='dshgg-menuSeparator' role='separator' />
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
  return <div className='dshgg-menuNote'>{...flatChildren(props.children)}</div>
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
  /** Extra popup class, such as `dshgg-panelMenu`, applied to the menu surface. */
  readonly menuClassName?: string
  /** Disable the trigger and close the popup while it is disabled. */
  readonly disabled?: boolean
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
    <div className={props.wrapClassName} ref={wrap}>
      <button
        type='button'
        className='dshgg-iconBtn'
        aria-label={t('menu.more')}
        title={t('menu.more')}
        aria-haspopup='menu'
        aria-expanded={props.open}
        disabled={disabled}
        ref={(node: HTMLButtonElement | null): void => {
          trigger.current = node
          if (props.triggerRef !== undefined) props.triggerRef.current = node
        }}
        onClick={() => props.onOpenChange(!props.open)}
      >
        <MoreIcon size={14} />
      </button>
      {props.open ? (
        <MenuSurface
          label={t('menu.more')}
          alignEnd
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

/** Rect a popup anchors below. */
export interface MenuAnchorRect {
  /** Bottom edge in viewport coordinates. */
  readonly bottom: number
  /** Right edge in viewport coordinates. */
  readonly right: number
  /** Trigger width. */
  readonly width: number
  /** Trigger height. */
  readonly height: number
}

/** Viewport a popup must fit inside. */
export interface MenuAnchorViewport {
  /** Viewport width. */
  readonly width: number
  /** Viewport height. */
  readonly height: number
}

/** Viewport position and height cap of one anchored popup. */
export interface MenuAnchor {
  /** Top edge. */
  readonly top: number
  /** Distance from the viewport's right edge. */
  readonly right: number
  /** Height cap, so the popup scrolls instead of crossing the viewport bottom. */
  readonly maxHeight: number
}

/**
 * Place a popup below its trigger and keep it inside the viewport.
 * @param rect - trigger rect in viewport coordinates.
 * @param viewport - viewport size.
 * @returns the anchor geometry, or undefined for a zero-size trigger.
 */
export function menuAnchor(
  rect: MenuAnchorRect,
  viewport: MenuAnchorViewport,
): MenuAnchor | undefined {
  if (rect.width === 0 && rect.height === 0) return undefined
  const top = rect.bottom + 6
  return {
    top,
    right: Math.max(8, viewport.width - rect.right),
    maxHeight: Math.max(160, viewport.height - top - 8),
  }
}
