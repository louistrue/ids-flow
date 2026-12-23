"use client"

import {
  BaseEdge,
  EdgeLabelRenderer,
  getBezierPath,
  getSmoothStepPath,
  useReactFlow,
  type EdgeProps,
} from "@xyflow/react"
import { X } from "lucide-react"

type PathFunction = typeof getBezierPath | typeof getSmoothStepPath

/** A connection with a button to remove it while it, or the facet it starts from, is selected. */
function removable(getPath: PathFunction) {
  return function RemovableEdge(props: EdgeProps) {
    const { id, sourceX, sourceY, sourcePosition, targetX, targetY, targetPosition, selected, data, style, interactionWidth } = props
    const { deleteElements } = useReactFlow()
    const [path, labelX, labelY] = getPath({ sourceX, sourceY, sourcePosition, targetX, targetY, targetPosition })

    return (
      <>
        <BaseEdge
          id={id}
          path={path}
          interactionWidth={interactionWidth}
          style={selected ? { ...style, strokeWidth: 3, stroke: "var(--primary)" } : style}
        />
        {(selected || data?.removable === true) && (
          <EdgeLabelRenderer>
            <button
              type="button"
              aria-label="Remove connection"
              title="Remove connection"
              onClick={() => void deleteElements({ edges: [{ id }] })}
              className="nodrag nopan pointer-events-auto absolute flex h-5 w-5 items-center justify-center rounded-full border border-border bg-card text-muted-foreground shadow-md transition-colors hover:border-destructive hover:text-destructive focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
              style={{ transform: `translate(-50%, -50%) translate(${labelX}px, ${labelY}px)`, zIndex: 1001 }}
            >
              <X className="h-3 w-3" />
            </button>
          </EdgeLabelRenderer>
        )}
      </>
    )
  }
}

export const edgeTypes = {
  default: removable(getBezierPath),
  smoothstep: removable(getSmoothStepPath),
}
