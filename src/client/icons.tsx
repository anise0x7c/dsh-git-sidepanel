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

/** Up arrow paired with the ahead count of a branch. */
export function ArrowUpIcon(props: IconProps): React.ReactElement {
  const size = props?.size ?? 11
  return svgIcon(
    size,
    [<path key='stem' d='M8 12.8V3.5' />, <path key='head' d='M4.6 6.9 8 3.5l3.4 3.4' />],
    { className: props?.className },
  )
}

/** Down arrow paired with the behind count of a branch. */
export function ArrowDownIcon(props: IconProps): React.ReactElement {
  const size = props?.size ?? 11
  return svgIcon(
    size,
    [<path key='stem' d='M8 3.2v9.3' />, <path key='head' d='M4.6 9.1 8 12.5l3.4-3.4' />],
    { className: props?.className },
  )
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

/** Opposing arrows shared by every Sync action. */
export function SyncIcon(props: IconProps): React.ReactElement {
  const size = props?.size ?? 14
  return svgIcon(
    size,
    [
      <path key='topStem' d='M2.6 6h10.8' />,
      <path key='topHead' d='M11 3.6 13.4 6 11 8.4' />,
      <path key='bottomStem' d='M13.4 10H2.6' />,
      <path key='bottomHead' d='M5 7.6 2.6 10 5 12.4' />,
    ],
    { strokeWidth: 1.25, className: props?.className },
  )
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

/** Repository glyph from Code OSS's `repo` codicon. */
export function RepoIcon(props: IconProps): React.ReactElement {
  const size = props?.size ?? 16
  return svgIcon(
    size,
    <path d='M12.5 12C12.776 12 13 11.776 13 11.5V3C13 1.895 12.105 1 11 1H5C3.895 1 3 1.895 3 3V13C3 14.105 3.895 15 5 15V15.5C5 15.702 5.122 15.885 5.309 15.962C5.495 16.039 5.711 15.997 5.854 15.854L6.5 15.208L7.146 15.854C7.242 15.95 7.37 16 7.5 16C7.564 16 7.63 15.987 7.691 15.962C7.878 15.885 8 15.702 8 15.5V15H12.5C12.776 15 13 14.776 13 14.5C13 14.224 12.776 14 12.5 14H8V13.5C8 13.224 7.776 13 7.5 13H5.5C5.224 13 5 13.224 5 13.5V14C4.448 14 4 13.552 4 13V12H12.5ZM4 3C4 2.448 4.448 2 5 2H11C11.552 2 12 2.448 12 3V11H4V3Z' />,
    { fill: 'currentColor', className: props?.className },
  )
}

/** Selected repository glyph from Code OSS's `repo-selected` codicon. */
export function RepoSelectedIcon(props: IconProps): React.ReactElement {
  const size = props?.size ?? 16
  return svgIcon(
    size,
    <path d='M12.5 12C12.776 12 13 11.776 13 11.5V3C13 1.895 12.105 1 11 1H5C3.895 1 3 1.895 3 3V13C3 14.105 3.895 15 5 15V15.5C5 15.702 5.122 15.885 5.309 15.962C5.495 16.039 5.711 15.997 5.854 15.854L6.5 15.208L7.146 15.854C7.242 15.95 7.37 16 7.5 16C7.564 16 7.63 15.987 7.691 15.962C7.878 15.885 8 15.702 8 15.5V15H12.5C12.776 15 13 14.776 13 14.5C13 14.224 12.776 14 12.5 14H8V13.5C8 13.224 7.776 13 7.5 13H5.5C5.224 13 5 13.224 5 13.5V14C4.448 14 4 13.552 4 13V12H12.5ZM5.646 5.646C5.841 5.451 6.158 5.451 6.353 5.646L7.499 6.792L10.145 4.146C10.34 3.951 10.657 3.951 10.852 4.146C11.047 4.341 11.047 4.658 10.852 4.853L7.852 7.853C7.754 7.951 7.626 7.999 7.498 7.999C7.37 7.999 7.242 7.95 7.144 7.853L5.644 6.353C5.449 6.158 5.449 5.841 5.644 5.646H5.646Z' />,
    { fill: 'currentColor', className: props?.className },
  )
}

/** Submodule repository glyph from Code OSS's `archive` codicon. */
export function ArchiveIcon(props: IconProps): React.ReactElement {
  const size = props?.size ?? 16
  return svgIcon(
    size,
    <path d='M6.5 8C6.22386 8 6 8.22386 6 8.5C6 8.77614 6.22386 9 6.5 9H9.5C9.77614 9 10 8.77614 10 8.5C10 8.22386 9.77614 8 9.5 8H6.5ZM1 3.5C1 2.67157 1.67157 2 2.5 2H13.5C14.3284 2 15 2.67157 15 3.5V4.5C15 5.15311 14.5826 5.70873 14 5.91465V11.5C14 12.8807 12.8807 14 11.5 14H4.5C3.11929 14 2 12.8807 2 11.5V5.91465C1.4174 5.70873 1 5.15311 1 4.5V3.5ZM2.5 3C2.22386 3 2 3.22386 2 3.5V4.5C2 4.77614 2.22386 5 2.5 5H13.5C13.7761 5 14 4.77614 14 4.5V3.5C14 3.22386 13.7761 3 13.5 3H2.5ZM3 6V11.5C3 12.3284 3.67157 13 4.5 13H11.5C12.3284 13 13 12.3284 13 11.5V6H3Z' />,
    { fill: 'currentColor', className: props?.className },
  )
}

/** Linked-worktree repository glyph from Code OSS's `worktree` codicon. */
export function WorktreeIcon(props: IconProps): React.ReactElement {
  const size = props?.size ?? 16
  return svgIcon(
    size,
    <path d='M12.854 14.8542L14.854 12.8542C15.049 12.6592 15.049 12.3422 14.854 12.1472L12.854 10.1472C12.659 9.95223 12.342 9.95223 12.147 10.1472C11.952 10.3422 11.952 10.6592 12.147 10.8542L13.293 12.0002H8.5C8.225 12.0002 8 11.7752 8 11.5002V5.50023C8 5.22523 8.225 5.00023 8.5 5.00023H13.293L12.147 6.14623C12.049 6.24423 12.001 6.37223 12.001 6.50023C12.001 6.62823 12.05 6.75623 12.147 6.85423C12.342 7.04923 12.659 7.04923 12.854 6.85423L14.854 4.85423C15.049 4.65923 15.049 4.34223 14.854 4.14723L12.854 2.14723C12.659 1.95223 12.342 1.95223 12.147 2.14723C11.952 2.34223 11.952 2.65923 12.147 2.85423L13.293 4.00023H8.5C7.673 4.00023 7 4.67323 7 5.50023V8.00023H1.5C1.224 8.00023 1 8.22423 1 8.50023C1 8.77623 1.224 9.00023 1.5 9.00023H7V11.5002C7 12.3272 7.673 13.0002 8.5 13.0002H13.293L12.147 14.1462C12.049 14.2442 12.001 14.3722 12.001 14.5002C12.001 14.6282 12.05 14.7562 12.147 14.8542C12.342 15.0492 12.659 15.0492 12.854 14.8542Z' />,
    { fill: 'currentColor', className: props?.className },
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
