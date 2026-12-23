"use client"

import { Handle } from "@xyflow/react"
import { Card } from "@/components/ui/card"
import { Box } from "lucide-react"
import { getFacet } from "@/lib/facet-colors"
import { describeField } from "@/lib/field-restrictions"
import type { EntityNodeData } from "@/lib/graph-types"
import type { FacetNodeProps } from "./facet-node-props"
import { getEntityNames } from "@/lib/spec-facets"
import { getFacetSourcePosition } from "./use-source-handle-position"

export function EntityNode({ data, selected }: FacetNodeProps<EntityNodeData>) {
  const facet = getFacet("entity")
  const showCardinality = data.isInRequirements === true
  const names = getEntityNames(data)
  const [name, ...alternatives] = names
  const predefinedType = data.predefinedType === "None" ? "" : describeField(data, "predefinedType")

  return (
    <Card
      className={`min-w-[200px] max-w-[280px] bg-card border-2 transition-all ${selected ? `${facet.border} ring-2 ${facet.ring}` : "border-border"}`}
    >
      <div className="p-3">
        <div className="flex items-center gap-2 mb-1">
          <div className={`p-1.5 rounded ${facet.iconBg}`}>
            <Box className={`h-4 w-4 ${facet.text}`} />
          </div>
          <h3 className="font-semibold text-sm text-foreground font-mono flex-1 truncate">{name || (data.hasRestriction ? "Restricted entity" : "Entity")}</h3>
        </div>
        <div className="flex items-center justify-between gap-2">
          <p className="text-xs text-muted-foreground font-mono truncate" title={alternatives.length > 0 ? names.join(" or ") : undefined}>
            {alternatives.length > 0 && <span className="text-foreground">or {alternatives.join(", ")}</span>}
            {alternatives.length > 0 && predefinedType && " · "}
            {predefinedType || (alternatives.length === 0 && "Entity")}
          </p>
          {showCardinality && (
            <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-emerald-500 text-white" title="Required">
              R
            </span>
          )}
        </div>
      </div>
      <Handle type="source" position={getFacetSourcePosition(data)} className={facet.handle} />
    </Card>
  )
}
