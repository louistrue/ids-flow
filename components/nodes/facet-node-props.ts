import type { Node, NodeProps } from "@xyflow/react"

/** Fields graph-canvas adds to every node's data before handing it to React Flow. */
export interface CanvasNodeData {
  entityContext?: string | null
  isInRequirements?: boolean
  hasRestriction?: boolean
  arrangeMode?: "grouped" | "stacked"
}

/** Props of a custom node whose graph data is `T`. */
export type FacetNodeProps<T extends object> = NodeProps<Node<T & CanvasNodeData & Record<string, unknown>>>
