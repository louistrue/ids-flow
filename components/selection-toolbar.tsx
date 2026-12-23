"use client"

import { NodeToolbar, Position } from "@xyflow/react"
import { Copy, Trash2, Unlink } from "lucide-react"
import { cn } from "@/lib/utils"

interface SelectionToolbarProps {
  nodeIds: string[]
  /** The selection consists of specifications only, so duplicating takes their facets along. */
  specsOnly: boolean
  /** Something in the selection has a connection that can be removed. */
  connected: boolean
  onDuplicate: (nodeIds: string[]) => void
  onDisconnect: (nodeIds: string[]) => void
  onDelete: (nodeIds: string[]) => void
}

const BUTTON =
  "inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-xs font-medium text-foreground transition-colors hover:bg-foreground/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 disabled:pointer-events-none disabled:opacity-40"

/** What can be done with the selected nodes, shown right above them. */
export function SelectionToolbar({ nodeIds, specsOnly, connected, onDuplicate, onDisconnect, onDelete }: SelectionToolbarProps) {
  return (
    <NodeToolbar nodeId={nodeIds} isVisible={nodeIds.length > 0} position={Position.Top}>
      <div
        role="toolbar"
        aria-label="Selection"
        className="nodrag nopan flex items-center gap-0.5 rounded-lg border border-border bg-card p-1 shadow-lg"
      >
        <button
          type="button"
          className={BUTTON}
          onClick={() => onDuplicate(nodeIds)}
          title={specsOnly ? "Copy the specification with its own copy of every facet" : "Copy the selection (Ctrl/⌘ + D)"}
        >
          <Copy className="h-3.5 w-3.5" />
          {specsOnly ? "Duplicate with facets" : "Duplicate"}
        </button>
        <button
          type="button"
          className={BUTTON}
          disabled={!connected}
          onClick={() => onDisconnect(nodeIds)}
          title="Remove the connections and keep the nodes"
        >
          <Unlink className="h-3.5 w-3.5" />
          Disconnect
        </button>
        <button
          type="button"
          className={cn(BUTTON, "text-destructive hover:bg-destructive/10")}
          onClick={() => onDelete(nodeIds)}
          title="Delete (Delete or Backspace)"
        >
          <Trash2 className="h-3.5 w-3.5" />
          Delete
        </button>
      </div>
    </NodeToolbar>
  )
}
