"use client"

import { Fragment, useMemo } from "react"
import { ChevronRight, File, History, Replace } from "lucide-react"
import type { GraphEdge, GraphNode, IdsMetadata } from "@/lib/graph-types"
import { nodeText, nodeTypeLabel, specsOf } from "@/lib/spec-graph"

interface EditorBreadcrumbProps {
  metadata: IdsMetadata | null
  nodes: GraphNode[]
  edges: GraphEdge[]
  selectedNode: GraphNode | null
  unsaved: boolean
  onLocate: (nodeId: string) => void
  onOpenBulkEdit: () => void
  onOpenRevisions: () => void
}

const ACTION =
  "inline-flex shrink-0 items-center gap-1.5 rounded-md px-2 py-1 text-xs text-muted-foreground transition-colors hover:bg-foreground/10 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"

/** Where the user is: the IDS file, one of its specifications, one of that specification's facets. */
export function EditorBreadcrumb({
  metadata,
  nodes,
  edges,
  selectedNode,
  unsaved,
  onLocate,
  onOpenBulkEdit,
  onOpenRevisions,
}: EditorBreadcrumbProps) {
  const specs = useMemo(() => nodes.filter(node => node.type === "spec"), [nodes])
  const parents = useMemo(
    () => (selectedNode ? specsOf(selectedNode.id, nodes, edges) : []),
    [selectedNode, nodes, edges],
  )

  const steps: { level: string; text: string; nodeId?: string }[] = [
    { level: "IDS file", text: metadata?.title || metadata?.fileName || "Untitled" },
  ]
  if (selectedNode && parents.length === 1) {
    const [spec] = parents
    steps.push({
      level: `Specification ${specs.indexOf(spec) + 1} of ${specs.length}`,
      text: nodeText(spec) || "Untitled",
      nodeId: spec.id,
    })
  } else if (selectedNode) {
    steps.push({ level: parents.length > 1 ? `In ${parents.length} specifications` : "Not connected", text: "" })
  } else {
    steps.push({ level: specs.length === 1 ? "1 specification" : `${specs.length} specifications`, text: "" })
  }
  if (selectedNode && selectedNode.type !== "spec") {
    steps.push({ level: nodeTypeLabel(selectedNode.type), text: nodeText(selectedNode), nodeId: selectedNode.id })
  }

  return (
    <div className="flex h-9 flex-none items-center gap-2 border-b border-border bg-muted/30 px-3 text-xs">
      <nav aria-label="Position in the file" className="flex min-w-0 flex-1 items-center gap-1.5 overflow-hidden">
        <File className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
        {steps.map((step, index) => {
          const content = (
            <>
              <span className="shrink-0 text-muted-foreground">{step.level}</span>
              {step.text && <span className="truncate font-medium text-foreground">{step.text}</span>}
            </>
          )
          const { nodeId } = step
          return (
            <Fragment key={index}>
              {index > 0 && <ChevronRight className="h-3 w-3 shrink-0 text-muted-foreground/60" />}
              {nodeId ? (
                <button
                  type="button"
                  onClick={() => onLocate(nodeId)}
                  title={`Go to ${step.text || step.level}`}
                  className="flex min-w-0 items-center gap-1.5 rounded px-1 py-0.5 hover:bg-foreground/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
                >
                  {content}
                </button>
              ) : (
                <span className="flex min-w-0 items-center gap-1.5 px-1" title={step.text || undefined}>{content}</span>
              )}
            </Fragment>
          )
        })}
      </nav>
      {unsaved && (
        <span
          role="status"
          className="inline-flex shrink-0 items-center gap-1.5 text-amber-700 dark:text-amber-400"
          title="Your work stays in this browser tab until you close it. Export the IDS or the canvas to keep it. Only the canvas file holds facets that are connected to no specification."
        >
          <span className="h-2 w-2 rounded-full bg-amber-500" />
          <span className="hidden sm:inline">Unsaved changes</span>
        </span>
      )}
      <button type="button" className={ACTION} onClick={onOpenBulkEdit} aria-label="Bulk edit" title="Change a value in many facets at once">
        <Replace className="h-3.5 w-3.5" />
        <span className="hidden md:inline">Bulk edit</span>
      </button>
      <button type="button" className={ACTION} onClick={onOpenRevisions} aria-label="Revisions" title="Go back to an earlier state">
        <History className="h-3.5 w-3.5" />
        <span className="hidden md:inline">Revisions</span>
      </button>
    </div>
  )
}
