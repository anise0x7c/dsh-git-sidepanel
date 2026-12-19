/**
 * Inline SVG icon components; all of them are sized from a single helper.
 */

import * as React from 'react'

/** Props every icon component accepts. */
export interface IconProps {
  /** Icon edge length in pixels. */
  readonly size?: number
  /** Extra class name. */
  readonly className?: string
}

/** Presentation options for {@link svgIcon}. */
interface SvgIconOptions {
  /** SVG fill; defaults to `none`. */
  readonly fill?: string
  /** Stroke width; defaults to 1.3. */
  readonly strokeWidth?: number
  /** Extra class name; undefined means no extra class. */
  readonly className?: string | undefined
}

/** A React component that draws one inline SVG icon. */
export type IconComponent = (props: IconProps) => React.ReactElement

/**
 * Build one inline SVG with the shared sizing and accessibility attributes.
 * @param size - edge length in pixels.
 * @param path - child shapes.
 * @param options - fill, stroke width and class name.
 * @returns the SVG element.
 */
export function svgIcon(
  size: number,
  path: React.ReactNode,
  options: SvgIconOptions = {},
): React.ReactElement {
  return (
    <svg
      xmlns='http://www.w3.org/2000/svg'
      width={size}
      height={size}
      viewBox='0 0 16 16'
      fill={options.fill ?? 'none'}
      stroke={options.fill === 'currentColor' ? 'none' : 'currentColor'}
      strokeWidth={options.strokeWidth ?? 1.3}
      strokeLinecap='round'
      strokeLinejoin='round'
      aria-hidden={true}
      focusable={false}
      className={options.className}
    >
      {path}
    </svg>
  )
}

export function GitBranchIcon(props: IconProps): React.ReactElement {
  const size = props?.size ?? 16
  return svgIcon(size, [
    <circle key='a' cx={4.5} cy={3.5} r={1.6} />,
    <circle key='b' cx={4.5} cy={12.5} r={1.6} />,
    <circle key='c' cx={11.5} cy={6.5} r={1.6} />,
    <path key='d' d='M4.5 5.1v5.8' />,
    <path key='e' d='M11.5 8.1c0 2.1-2.4 3-7 3.4' />,
  ])
}

export function ArrowLeftIcon(props: IconProps): React.ReactElement {
  const size = props?.size ?? 14
  return svgIcon(size, [<path key='a' d='M13 8H4' />, <path key='b' d='M7.5 3.5 3 8l4.5 4.5' />])
}

export function ChevronRightIcon(props: IconProps): React.ReactElement {
  const size = props?.size ?? 12
  return svgIcon(size, <path d='M6 3.5 10.5 8 6 12.5' />, { className: props?.className })
}

export function ChevronDownIcon(props: IconProps): React.ReactElement {
  const size = props?.size ?? 12
  return svgIcon(size, <path d='M3.5 6 8 10.5 12.5 6' />, { className: props?.className })
}

export function RefreshIcon(props: IconProps): React.ReactElement {
  const size = props?.size ?? 14
  return svgIcon(size, [
    <path key='a' d='M13 8a5 5 0 1 1-1.7-3.75' />,
    <path key='b' d='M13 2.5v3.2H9.8' />,
  ])
}

/**
 * Fetch from all remotes, after Code OSS's Source Control Graph action: a
 * dashed twin-tail arrow descending into a repository node, so it stays
 * distinguishable from the solid Pull arrow at header size.
 */
export function RepoFetchIcon(props: IconProps): React.ReactElement {
  const size = props?.size ?? 14
  return svgIcon(
    size,
    [
      <path key='tailLeft1' d='M6.3 2.1v2.2' />,
      <path key='tailLeft2' d='M6.3 5.3v1.4' />,
      <path key='tailRight1' d='M9.7 2.1v2.2' />,
      <path key='tailRight2' d='M9.7 5.3v1.4' />,
      <path key='head' d='M5 7.2 8 10.3 11 7.2' />,
      <path key='lineLeft' d='M2.2 12.6h3.9' />,
      <path key='lineRight' d='M9.9 12.6h3.9' />,
      <circle key='node' cx={8} cy={12.6} r={1.7} />,
    ],
    { strokeWidth: 1.1, className: props?.className },
  )
}

/**
 * Pull the upstream, after Code OSS's Source Control Graph action: an arrow
 * descending into a repository node.
 */
export function RepoPullIcon(props: IconProps): React.ReactElement {
  const size = props?.size ?? 14
  return svgIcon(
    size,
    [
      <path key='stem' d='M8 1.9v5.7' />,
      <path key='head' d='M5.4 7.6 8 10.2 10.6 7.6' />,
      <path key='lineLeft' d='M2.2 12.6h3.9' />,
      <path key='lineRight' d='M9.9 12.6h3.9' />,
      <circle key='node' cx={8} cy={12.6} r={1.7} />,
    ],
    { strokeWidth: 1.1, className: props?.className },
  )
}

/**
 * Push to the upstream, after Code OSS's Source Control Graph action: an arrow
 * rising out of a repository node.
 */
export function RepoPushIcon(props: IconProps): React.ReactElement {
  const size = props?.size ?? 14
  return svgIcon(
    size,
    [
      <path key='stem' d='M8 11.1V5.8' />,
      <path key='head' d='M5.4 5.8 8 3.2 10.6 5.8' />,
      <path key='lineLeft' d='M2.2 12.6h3.9' />,
      <path key='lineRight' d='M9.9 12.6h3.9' />,
      <circle key='node' cx={8} cy={12.6} r={1.7} />,
    ],
    { strokeWidth: 1.1, className: props?.className },
  )
}

export function PlusIcon(props: IconProps): React.ReactElement {
  const size = props?.size ?? 14
  return svgIcon(size, [<path key='a' d='M8 3v10' />, <path key='b' d='M3 8h10' />])
}

export function MinusIcon(props: IconProps): React.ReactElement {
  const size = props?.size ?? 14
  return svgIcon(size, <path d='M3 8h10' />)
}

export function UndoIcon(props: IconProps): React.ReactElement {
  const size = props?.size ?? 14
  return svgIcon(size, [
    <path key='a' d='M5.5 4.5 2.5 7.5l3 3' />,
    <path key='b' d='M2.5 7.5H9a4 4 0 0 1 0 8H7' />,
  ])
}

export function CheckIcon(props: IconProps): React.ReactElement {
  const size = props?.size ?? 14
  return svgIcon(size, <path d='M3 8.5 6.2 11.5 13 4.5' />)
}

/** Overflow ellipsis, after Code OSS's `ellipsis` codicon. */
export function MoreIcon(props: IconProps): React.ReactElement {
  const size = props?.size ?? 16
  return svgIcon(
    size,
    [
      <circle key='a' cx={3.5} cy={8} r={1.1} fill='currentColor' stroke='none' />,
      <circle key='b' cx={8} cy={8} r={1.1} fill='currentColor' stroke='none' />,
      <circle key='c' cx={12.5} cy={8} r={1.1} fill='currentColor' stroke='none' />,
    ],
    { className: props?.className },
  )
}

export function CloseIcon(props: IconProps): React.ReactElement {
  const size = props?.size ?? 12
  return svgIcon(size, [<path key='a' d='M4 4l8 8' />, <path key='b' d='M12 4l-8 8' />])
}

export function TrashIcon(props: IconProps): React.ReactElement {
  const size = props?.size ?? 14
  return svgIcon(size, [
    <path key='a' d='M3 4.5h10' />,
    <path key='b' d='M6 4.5V3h4v1.5' />,
    <path key='c' d='M4.5 4.5 5 13h6l.5-8.5' />,
    <path key='d' d='M6.8 6.8v4M9.2 6.8v4' />,
  ])
}

export function FileIcon(props: IconProps): React.ReactElement {
  const size = props?.size ?? 14
  return svgIcon(size, [<path key='a' d='M4 1.8h5l3 3v9.4H4z' />, <path key='b' d='M9 1.8v3h3' />])
}

export function FolderIcon(props: IconProps): React.ReactElement {
  const size = props?.size ?? 14
  return svgIcon(
    size,
    <path d='M2 4.2a1.2 1.2 0 0 1 1.2-1.2h3l1.4 1.4h5.2A1.2 1.2 0 0 1 14 5.6v6.2a1.2 1.2 0 0 1-1.2 1.2H3.2A1.2 1.2 0 0 1 2 11.8z' />,
    { className: props?.className },
  )
}

export function AlertIcon(props: IconProps): React.ReactElement {
  const size = props?.size ?? 16
  return svgIcon(size, [
    <circle key='a' cx={8} cy={8} r={6.4} />,
    <path key='b' d='M8 4.8v4.2' />,
    <path key='c' d='M8 11.6h.01' />,
  ])
}

/** Checked-out branch reference, after Code OSS's `target` codicon. */
export function TargetIcon(props: IconProps): React.ReactElement {
  const size = props?.size ?? 16
  return svgIcon(
    size,
    [
      <circle key='a' cx={8} cy={8} r={6} />,
      <circle key='b' cx={8} cy={8} r={3.5} />,
      <circle key='c' cx={8} cy={8} r={1} fill='currentColor' />,
    ],
    { strokeWidth: 1.1, className: props?.className },
  )
}

/** Remote-tracking branch reference, after Code OSS's `cloud` codicon. */
export function CloudIcon(props: IconProps): React.ReactElement {
  const size = props?.size ?? 16
  return svgIcon(
    size,
    <path d='M4.6 12.5h7.1a2.8 2.8 0 0 0 .4-5.57A4.2 4.2 0 0 0 4 6.3a3.1 3.1 0 0 0 .6 6.2z' />,
    { strokeWidth: 1.1, className: props?.className },
  )
}

/** Tag reference, after Code OSS's `tag` codicon. */
export function TagIcon(props: IconProps): React.ReactElement {
  const size = props?.size ?? 16
  return svgIcon(
    size,
    [<path key='a' d='M2.5 2.5h5l6 6-5 5-6-6z' />, <circle key='b' cx={5.4} cy={5.4} r={1} />],
    { strokeWidth: 1.1, className: props?.className },
  )
}

/** Four-point sparkle marking a generated message. */
export function SparkleIcon(props: IconProps): React.ReactElement {
  const size = props?.size ?? 14
  return svgIcon(
    size,
    [
      <path key='a' d='M7 1.9 8.6 5.9 12.6 7.5 8.6 9.1 7 13.1 5.4 9.1 1.4 7.5 5.4 5.9z' />,
      <path key='b' d='M12.4 11.1v3' />,
      <path key='c' d='M10.9 12.6h3' />,
    ],
    { strokeWidth: 1.1, className: props?.className },
  )
}
