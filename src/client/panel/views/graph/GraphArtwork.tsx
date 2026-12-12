/**
 * The commit graph's drawing primitives: the theme color reference, the one line
 * layer that carries every row's swimlanes, and the node cell of one row.
 *
 * Presentational only; the layout comes from the pure `git/graph.ts`.
 */

import * as React from 'react'
import type { GraphColor, GraphLayer, GraphRowGeometry } from '../../../git/graph.ts'
import graph from './graph.module.css'

/**
 * CSS value of a graph color identifier.
 * @param color - graph color.
 * @returns `var(--dshgg-scm-…)` reference.
 */
export function graphColorValue(color: GraphColor): string {
  return `var(--dshgg-scm-${color})`
}

/** Props of the rows' shared line layer. */
export interface GraphBodyProps {
  /** The whole graph's lines and node gaps. */
  readonly layer: GraphLayer
  /** Document-unique id of the layer's mask. */
  readonly maskId: string
  /** Row whose node gap is closed, if any. */
  readonly hovered: number | null
  /** The commit rows. */
  readonly children?: React.ReactNode
}

/**
 * The graph's rows and the one layer that draws their lines. The layer takes the
 * rows as children so a hover only re-renders the layer and its mask, never the
 * rows themselves.
 * @param props - layer, hovered row and rows.
 * @returns the rows with their line layer.
 */
export function GraphBody(props: GraphBodyProps): React.ReactElement {
  const layer = props.layer
  return (
    <div className={graph.graphBody}>
      <svg
        className={graph.graphLayer}
        width={layer.width}
        height={layer.height}
        viewBox={`0 0 ${layer.width} ${layer.height}`}
        aria-hidden='true'
        focusable={false}
      >
        <defs>
          <mask
            id={props.maskId}
            maskUnits='userSpaceOnUse'
            x={0}
            y={0}
            width={layer.width}
            height={layer.height}
          >
            <rect x={0} y={0} width={layer.width} height={layer.height} fill='white' />
            {layer.gaps.map((gap) => (
              <circle
                key={`gap:${gap.row}`}
                className='dshgg-graphGap'
                cx={gap.cx}
                cy={gap.cy}
                r={props.hovered === gap.row ? gap.hoverGap : gap.gap}
                fill='black'
              />
            ))}
          </mask>
        </defs>
        <g className='dshgg-graphLines' mask={`url(#${props.maskId})`}>
          {layer.paths.map((path, index) => (
            <path
              // biome-ignore lint/suspicious/noArrayIndexKey: the drawn order is the key's identity; it stays stable.
              key={`${path.color}:${path.width ?? 1}:${index}`}
              className={graph.graphEdge}
              data-color={path.color}
              data-width={path.width === undefined ? undefined : String(path.width)}
              d={path.d}
              style={
                path.width === undefined
                  ? { stroke: graphColorValue(path.color) }
                  : { stroke: graphColorValue(path.color), strokeWidth: `${path.width}px` }
              }
            />
          ))}
        </g>
      </svg>
      {props.children}
    </div>
  )
}

/**
 * The row's cell (Code OSS `renderSCMHistoryItemGraph`): the node on top of the
 * section's line layer, sized to the row's graph width so the text starts right
 * after it. The node circles carry their hover radii as custom properties for
 * the stylesheet.
 * @param props - row geometry.
 * @returns the SVG cell.
 */
export function GraphCell(props: { geometry: GraphRowGeometry }): React.ReactElement {
  const geometry = props.geometry
  const node = geometry.node
  return (
    <svg
      className={graph.graphSvg}
      width={geometry.width}
      height={geometry.height}
      viewBox={`0 0 ${geometry.width} ${geometry.height}`}
      aria-hidden='true'
      focusable={false}
    >
      {node.circles.map((circle, index) => (
        <circle
          // biome-ignore lint/suspicious/noArrayIndexKey: the drawn order is the key's identity; it stays stable.
          key={`node:${index}`}
          className={graph.graphNode}
          data-shape={node.shape}
          data-paint={circle.paint}
          data-color={node.color}
          cx={node.cx}
          cy={node.cy}
          r={circle.r}
          {...(circle.paint === 'ring'
            ? {
                fill: 'none',
                strokeWidth: circle.strokeWidth,
                style: {
                  stroke: graphColorValue(node.color),
                  '--dshgg-node-hover-r': `${circle.hoverR}px`,
                  '--dshgg-node-hover-stroke': `${circle.hoverStrokeWidth}px`,
                } as React.CSSProperties,
              }
            : {
                style: {
                  fill: graphColorValue(node.color),
                  '--dshgg-node-hover-r': `${circle.hoverR}px`,
                } as React.CSSProperties,
              })}
        />
      ))}
    </svg>
  )
}
