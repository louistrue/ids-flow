"use client"

import { Handle } from "@xyflow/react"
import { Card } from "@/components/ui/card"
import { Layers } from "lucide-react"
import { getFacet } from "@/lib/facet-colors"
import { describeField } from "@/lib/field-restrictions"
import type { Cardinality, ClassificationNodeData } from "@/lib/graph-types"
import type { FacetNodeProps } from "./facet-node-props"
import { getFacetSourcePosition } from "./use-source-handle-position"

// Helper function to get cardinality badge styling
function getCardinalityBadge(cardinality?: Cardinality) {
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

export function ClassificationNode({ data, selected }: FacetNodeProps<ClassificationNodeData>) {
    const facet = getFacet("classification")
    const showCardinality = data.isInRequirements === true
    const badge = showCardinality ? getCardinalityBadge(data.cardinality) : null
    const system = describeField(data, "system")
    const hasSystem = Boolean(system)

    return (
        <Card
            className={`min-w-[220px] max-w-[320px] bg-card border-2 transition-all ${selected ? `${facet.border} ring-2 ${facet.ring}` : "border-border"}`}
        >
            <div className="p-3">
                <div className="flex items-center gap-2 mb-2">
                    <div className={`p-1.5 rounded ${facet.iconBg}`}>
                        <Layers className={`h-4 w-4 ${facet.text}`} />
                    </div>
                    <h3 className={`font-semibold text-sm font-mono flex-1 truncate ${hasSystem ? "text-foreground" : "italic text-muted-foreground"}`}>
                        {hasSystem ? system : "Any classification"}
                    </h3>
                </div>
                <div className="flex items-start justify-between gap-2">
                    <div className="space-y-1">
                        <p className="text-xs text-muted-foreground font-mono">Classification</p>
                        {data.value ? (
                            <p className="text-xs text-muted-foreground">
                                <span className={facet.text}>Code:</span>
                                <span className="ml-2 text-foreground font-mono">{data.value}</span>
                            </p>
                        ) : data.hasRestriction ? (
                            <p className="text-xs text-muted-foreground">
                                <span className={facet.text}>Code:</span>
                                <span className="ml-2 text-foreground">restricted (see attached)</span>
                            </p>
                        ) : (
                            <p className="text-xs italic text-muted-foreground">Any code</p>
                        )}
                        {data.uri && (
                            <p className="text-xs text-muted-foreground truncate">
                                <span className={facet.text}>URI:</span>
                                <span className="ml-2 text-foreground">{data.uri}</span>
                            </p>
                        )}
                    </div>
                    {badge && (
                        <span className={`text-[10px] font-semibold px-1.5 py-0.5 rounded ${badge.color}`} title={badge.title}>
                            {badge.label}
                        </span>
                    )}
                </div>
            </div>
            <Handle type="source" position={getFacetSourcePosition(data)} className={facet.handle} />
        </Card>
    )
}
