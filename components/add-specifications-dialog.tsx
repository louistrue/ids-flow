"use client"

import { useMemo, useState } from "react"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { extractSpecifications, nodeText, type GraphPart } from "@/lib/spec-graph"

interface AddSpecificationsDialogProps {
  fileName: string
  graph: GraphPart
  onAdd: (part: GraphPart) => void
  onClose: () => void
}

/** Choose which specifications of another IDS file to add to the open one. */
export function AddSpecificationsDialog({ fileName, graph, onAdd, onClose }: AddSpecificationsDialogProps) {
  const specs = useMemo(() => graph.nodes.filter(node => node.type === "spec"), [graph])
  const facetCounts = useMemo(
    () => specs.map(spec =>
      extractSpecifications(graph.nodes, graph.edges, [spec.id]).nodes
        .filter(node => node.type !== "spec" && node.type !== "restriction").length),
    [graph, specs],
  )
  const [chosen, setChosen] = useState<ReadonlySet<string>>(() => new Set(specs.map(spec => spec.id)))

  const toggle = (id: string, include: boolean) =>
    setChosen(before => {
      const after = new Set(before)
      if (include) after.add(id)
      else after.delete(id)
      return after
    })

  return (
    <Dialog open onOpenChange={open => !open && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Add specifications</DialogTitle>
          <DialogDescription className="break-words">
            From {fileName}. They are added to the open file with all their facets. Nothing on the canvas is replaced.
          </DialogDescription>
        </DialogHeader>
        <ul className="max-h-80 divide-y divide-border overflow-y-auto rounded-md border border-border">
          {specs.map((spec, index) => {
            const facets = facetCounts[index]
            return (
              <li key={spec.id}>
                <label className="flex cursor-pointer items-start gap-3 px-3 py-2 hover:bg-muted/40">
                  <Checkbox
                    className="mt-0.5"
                    checked={chosen.has(spec.id)}
                    onCheckedChange={checked => toggle(spec.id, checked === true)}
                  />
                  <span className="min-w-0 text-sm">
                    <span className="block break-words">{nodeText(spec) || "Untitled specification"}</span>
                    <span className="block text-xs text-muted-foreground">{facets} {facets === 1 ? "facet" : "facets"}</span>
                  </span>
                </label>
              </li>
            )
          })}
        </ul>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button
            disabled={chosen.size === 0}
            onClick={() => {
              onAdd(extractSpecifications(graph.nodes, graph.edges, specs.filter(spec => chosen.has(spec.id)).map(spec => spec.id)))
              onClose()
            }}
          >
            Add {chosen.size}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
