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

/** Diagonal arrow marking an action that opens the file elsewhere. */
export function ArrowUpRightIcon(props: IconProps): React.ReactElement {
  const size = props?.size ?? 14
  return svgIcon(size, [
    <path key='a' d='M4.5 11.5 11.5 4.5' />,
    <path key='b' d='M6 4.5h5.5V10' />,
  ])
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

/** Filled square that ends a running generation. */
export function StopIcon(props: IconProps): React.ReactElement {
  const size = props?.size ?? 14
  return svgIcon(size, <rect x='4' y='4' width='8' height='8' rx='1.2' />, {
    fill: 'currentColor',
    className: props?.className,
  })
}

/** Synchronize glyph from Code OSS's `sync` codicon. */
export function SyncIcon(props: IconProps): React.ReactElement {
  const size = props?.size ?? 14
  return svgIcon(
    size,
    <path d='M14 3.5V6.5C14 6.78 13.78 7 13.5 7H10.5C10.22 7 9.99999 6.78 9.99999 6.5C9.99999 6.22 10.22 6 10.5 6H12.58C11.78 4.17 10.01 3 7.99999 3C5.77999 3 3.79999 4.5 3.18999 6.64C3.12999 6.86 2.92999 7 2.70999 7C2.65999 7 2.61999 7 2.56999 6.98C2.29999 6.9 2.14999 6.63 2.22999 6.36C2.95999 3.79 5.32999 2 7.99999 2C10.05 2 11.91 3.02 13 4.69V3.5C13 3.22 13.22 3 13.5 3C13.78 3 14 3.22 14 3.5ZM13.42 9.02C13.16 8.95 12.88 9.1 12.8 9.37C12.19 11.51 10.22 13.01 7.98999 13.01C5.97999 13.01 4.20999 11.84 3.40999 10.01H5.48999C5.76999 10.01 5.98999 9.79 5.98999 9.51C5.98999 9.23 5.76999 9.01 5.48999 9.01H2.48999C2.20999 9.01 1.98999 9.23 1.98999 9.51V12.51C1.98999 12.79 2.20999 13.01 2.48999 13.01C2.76999 13.01 2.98999 12.79 2.98999 12.51V11.32C4.07999 12.98 5.93999 14.01 7.98999 14.01C10.66 14.01 13.03 12.22 13.76 9.65C13.84 9.38 13.68 9.11 13.41 9.03L13.42 9.02Z' />,
    { fill: 'currentColor', className: props?.className },
  )
}

/** Fetch-from-all-remotes glyph from Code OSS's `repo-fetch` codicon. */
export function RepoFetchIcon(props: IconProps): React.ReactElement {
  const size = props?.size ?? 14
  return svgIcon(
    size,
    [
      <path
        key='tip'
        d='M7.5 3C7.776 3 8 2.776 8 2.5V1.5C8 1.224 7.776 1 7.5 1C7.224 1 7 1.224 7 1.5V2.5C7 2.776 7.224 3 7.5 3Z'
      />,
      <path
        key='shaft'
        d='M7.5 10C7.372 10 7.245 9.95 7.15 9.85L4.15 6.85C4.05 6.755 4 6.628 4 6.5C4 6.372 4.05 6.245 4.15 6.15C4.245 6.05 4.373 6 4.5 6C4.627 6 4.755 6.05 4.85 6.15L7 8.29V7.5C7 7.22 7.22 7 7.5 7C7.78 7 8 7.22 8 7.5V8.29L10.15 6.15C10.245 6.05 10.372 6 10.5 6C10.628 6 10.755 6.05 10.85 6.15C10.95 6.245 11 6.373 11 6.5C11 6.627 10.95 6.755 10.85 6.85L7.85 9.85C7.755 9.95 7.628 10 7.5 10Z'
      />,
      <path
        key='node'
        fillRule='evenodd'
        clipRule='evenodd'
        d='M9.95 13H12.5C12.78 13 13 13.22 13 13.5C13 13.78 12.78 14 12.5 14H9.95C9.72 15.14 8.71 16 7.5 16C6.29 16 5.28 15.14 5.05 14H2.5C2.22 14 2 13.78 2 13.5C2 13.22 2.22 13 2.5 13H5.05C5.28 11.86 6.29 11 7.5 11C8.71 11 9.72 11.86 9.95 13ZM7.5 15C8.15 15 8.71 14.58 8.91 14C8.97 13.84 9 13.68 9 13.5C9 13.32 8.97 13.16 8.91 13C8.71 12.42 8.15 12 7.5 12C6.85 12 6.29 12.42 6.09 13C6.03 13.16 6 13.32 6 13.5C6 13.68 6.03 13.84 6.09 14C6.29 14.58 6.85 15 7.5 15Z'
      />,
      <path
        key='dot'
        d='M8 5.5C8 5.776 7.776 6 7.5 6C7.224 6 7 5.776 7 5.5V4.5C7 4.224 7.224 4 7.5 4C7.776 4 8 4.224 8 4.5V5.5Z'
      />,
    ],
    { fill: 'currentColor', className: props?.className },
  )
}

/** Pull glyph from Code OSS's `repo-pull` codicon. */
export function RepoPullIcon(props: IconProps): React.ReactElement {
  const size = props?.size ?? 14
  return svgIcon(
    size,
    [
      <path
        key='shaft'
        d='M4.85 6.15C4.755 6.05 4.627 6 4.5 6C4.372 6 4.245 6.05 4.15 6.15C4.05 6.245 4 6.373 4 6.5C4 6.627 4.05 6.755 4.15 6.85L7.15 9.85C7.245 9.95 7.372 10 7.5 10C7.628 10 7.755 9.95 7.85 9.85L10.85 6.85C10.95 6.755 11 6.628 11 6.5C11 6.372 10.95 6.245 10.85 6.15C10.755 6.05 10.627 6 10.5 6C10.373 6 10.245 6.05 10.15 6.15L8 8.29V1.5C8 1.22 7.78 1 7.5 1C7.22 1 7 1.22 7 1.5V8.29L4.85 6.15Z'
      />,
      <path
        key='node'
        fillRule='evenodd'
        clipRule='evenodd'
        d='M9.95 13H12.5C12.78 13 13 13.22 13 13.5C13 13.78 12.78 14 12.5 14H9.95C9.72 15.14 8.71 16 7.5 16C6.29 16 5.28 15.14 5.05 14H2.5C2.22 14 2 13.78 2 13.5C2 13.22 2.22 13 2.5 13H5.05C5.28 11.86 6.29 11 7.5 11C8.71 11 9.72 11.86 9.95 13ZM6.09 14C6.29 14.58 6.85 15 7.5 15C8.15 15 8.71 14.58 8.91 14C8.97 13.84 9 13.68 9 13.5C9 13.32 8.97 13.16 8.91 13C8.71 12.42 8.15 12 7.5 12C6.85 12 6.29 12.42 6.09 13C6.03 13.16 6 13.32 6 13.5C6 13.68 6.03 13.84 6.09 14Z'
      />,
    ],
    { fill: 'currentColor', className: props?.className },
  )
}

/** Push glyph from Code OSS's `repo-push` codicon. */
export function RepoPushIcon(props: IconProps): React.ReactElement {
  const size = props?.size ?? 14
  return svgIcon(
    size,
    [
      <path
        key='shaft'
        d='M4.85 4.85C4.755 4.95 4.627 5 4.5 5C4.372 5 4.245 4.95 4.15 4.85C4.05 4.755 4 4.627 4 4.5C4 4.373 4.05 4.245 4.15 4.15L7.15 1.15C7.245 1.05 7.372 1 7.5 1C7.628 1 7.755 1.05 7.85 1.15L10.85 4.15C10.95 4.245 11 4.372 11 4.5C11 4.628 10.95 4.755 10.85 4.85C10.755 4.95 10.627 5 10.5 5C10.373 5 10.245 4.95 10.15 4.85L8 2.71V9.5C8 9.78 7.78 10 7.5 10C7.22 10 7 9.78 7 9.5V2.71L4.85 4.85Z'
      />,
      <path
        key='node'
        fillRule='evenodd'
        clipRule='evenodd'
        d='M9.95 13H12.5C12.78 13 13 13.22 13 13.5C13 13.78 12.78 14 12.5 14H9.95C9.72 15.14 8.71 16 7.5 16C6.29 16 5.28 15.14 5.05 14H2.5C2.22 14 2 13.78 2 13.5C2 13.22 2.22 13 2.5 13H5.05C5.28 11.86 6.29 11 7.5 11C8.71 11 9.72 11.86 9.95 13ZM6.09 14C6.29 14.58 6.85 15 7.5 15C8.15 15 8.71 14.58 8.91 14C8.97 13.84 9 13.68 9 13.5C9 13.32 8.97 13.16 8.91 13C8.71 12.42 8.15 12 7.5 12C6.85 12 6.29 12.42 6.09 13C6.03 13.16 6 13.32 6 13.5C6 13.68 6.03 13.84 6.09 14Z'
      />,
    ],
    { fill: 'currentColor', className: props?.className },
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

/** Side-by-side diff glyph from Code OSS's `diff` codicon. */
export function DiffIcon(props: IconProps): React.ReactElement {
  const size = props?.size ?? 14
  return svgIcon(
    size,
    <path d='M5.5 2H2.5C1.673 2 1 2.673 1 3.5V12.5C1 13.327 1.673 14 2.5 14H5.5C6.327 14 7 13.327 7 12.5V3.5C7 2.673 6.327 2 5.5 2ZM2.5 3H5.5C5.775 3 6 3.224 6 3.5V5H2V3.5C2 3.224 2.225 3 2.5 3ZM5.5 13H2.5C2.225 13 2 12.776 2 12.5V6H6V12.5C6 12.776 5.775 13 5.5 13ZM13.5 2H10.5C9.673 2 9 2.673 9 3.5V12.5C9 13.327 9.673 14 10.5 14H13.5C14.327 14 15 13.327 15 12.5V3.5C15 2.673 14.327 2 13.5 2ZM10.5 3H13.5C13.775 3 14 3.224 14 3.5V8H10V3.5C10 3.224 10.225 3 10.5 3ZM13.5 13H10.5C10.225 13 10 12.776 10 12.5V10H14V12.5C14 12.776 13.775 13 13.5 13Z' />,
    { fill: 'currentColor', className: props?.className },
  )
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
