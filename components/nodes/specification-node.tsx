"use client"

import { type NodeProps } from "@xyflow/react"
import { Card } from "@/components/ui/card"
import { FileText } from "lucide-react"
import { PortLabelRow } from "./port-label-row"
import { type SpecificationNodeData, type Cardinality } from "@/lib/graph-types"

// Helper to get applicability cardinality display
function getApplicabilityBadge(cardinality?: Cardinality) {
  if (!cardinality || cardinality === "required") {
    return { label: "R", title: "Required", color: "bg-emerald-500 text-white" }
  }
  if (cardinality === "optional") {
    return { label: "O", title: "Optional", color: "bg-amber-500 text-white" }
  }
  if (cardinality === "prohibited") {
    return { label: "P", title: "Prohibited", color: "bg-red-500 text-white" }
  }
  return { label: "R", title: "Required", color: "bg-emerald-500 text-white" }
}

export function SpecificationNode({ data, selected }: NodeProps) {
  const nodeData = data as unknown as SpecificationNodeData & {
    highlightTarget?: 'applicability' | 'requirements'
    highlightColor?: string
    highlightSourceId?: string
    arrangeMode?: 'grouped' | 'stacked'
  }
  const applicabilityBadge = getApplicabilityBadge(nodeData.applicabilityCardinality)
  // In stacked mode the spec sits above a vertical column of facets, so the
  // applicability/requirements ports need to attach on the right side of the
  // card. Edges then route as clean orthogonal U-shapes up the right gutter
  // instead of S-curving across the card body.
  const portSide: 'left' | 'right' = nodeData.arrangeMode === 'stacked' ? 'right' : 'left'

  return (
    <Card
      className={`w-[280px] bg-card border-2 transition-all ${selected ? "border-primary ring-2 ring-primary/40" : "border-border"}`}
    >
      <div className="p-4">
        <div className="flex items-center gap-3 mb-3">
          <div className="p-2 rounded-lg bg-primary/10">
            <FileText className="h-5 w-5 text-primary" />
          </div>
          <div className="flex-1 min-w-0">
            <p className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">Specification</p>
            <h3 className="font-semibold text-sm text-foreground truncate">{nodeData.name}</h3>
            <p className="text-xs text-muted-foreground">{nodeData.ifcVersion}</p>
          </div>
          <span 
            className={`w-5 h-5 flex items-center justify-center text-[10px] font-bold rounded ${applicabilityBadge.color}`}
            title={applicabilityBadge.title}
          >
            {applicabilityBadge.label}
          </span>
        </div>
        {nodeData.description && (
          <div className="mb-3 p-2 bg-muted/30 rounded border border-border">
            <p className="text-xs text-muted-foreground whitespace-pre-wrap break-words">{nodeData.description}</p>
          </div>
        )}
        <div className="mt-4 pt-3 border-t border-border space-y-4">
          <PortLabelRow
            id="applicability"
            label="Applicability"
            handleColor="bg-accent"
            highlighted={nodeData.highlightTarget === 'applicability'}
            highlightColor={nodeData.highlightColor}
            highlightSourceId={nodeData.highlightSourceId}
            side={portSide}
          />
          <PortLabelRow
            id="requirements"
            label="Requirements"
            handleColor="bg-chart-3"
            highlighted={nodeData.highlightTarget === 'requirements'}
            highlightColor={nodeData.highlightColor}
            highlightSourceId={nodeData.highlightSourceId}
            side={portSide}
          />
        </div>
      </div>
    </Card>
  )
}

