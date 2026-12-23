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
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { findUsages, listValues, replaceValue, SHARED_FIELDS } from "@/lib/bulk-edit"
import type { GraphEdge, GraphNode } from "@/lib/graph-types"
import { nodeText, nodeTypeLabel } from "@/lib/spec-graph"

interface BulkEditDialogProps {
  nodes: GraphNode[]
  edges: GraphEdge[]
  onApply: (nodes: GraphNode[]) => void
  onClose: () => void
}

/** Replace a value that several facets share, after showing which specifications that reaches. */
export function BulkEditDialog({ nodes, edges, onApply, onClose }: BulkEditDialogProps) {
  const available = useMemo(
    () => SHARED_FIELDS.map(field => ({ field, values: listValues(nodes, edges, field) })).filter(({ values }) => values.length > 0),
    [nodes, edges],
  )
  const [fieldLabel, setFieldLabel] = useState(available[0]?.field.label ?? "")
  const [from, setFrom] = useState(available[0]?.values[0].value ?? "")
  const [to, setTo] = useState("")
  const [excluded, setExcluded] = useState<ReadonlySet<string>>(new Set())

  const current = available.find(({ field }) => field.label === fieldLabel)
  const usages = useMemo(
    () => (current && from ? findUsages(nodes, edges, current.field, from) : []),
    [nodes, edges, current, from],
  )
  const chosen = usages.filter(({ node }) => !excluded.has(node.id))
  const specCount = new Set(chosen.flatMap(({ specs }) => specs.map(spec => spec.id))).size
  const target = current?.field.upperCase ? to.trim().toUpperCase() : to.trim()
  const canApply = chosen.length > 0 && target !== "" && target !== from

  const chooseField = (label: string) => {
    setFieldLabel(label)
    setFrom(available.find(({ field }) => field.label === label)?.values[0].value ?? "")
    setExcluded(new Set())
  }

  const toggle = (id: string, include: boolean) =>
    setExcluded(before => {
      const after = new Set(before)
      if (include) after.delete(id)
      else after.add(id)
      return after
    })

  return (
    <Dialog open onOpenChange={open => !open && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Bulk edit</DialogTitle>
          <DialogDescription>
            Change a value everywhere it is used, or only where you want. Fields with a restriction are not included.
          </DialogDescription>
        </DialogHeader>

        {!current ? (
          <p className="py-6 text-center text-sm text-muted-foreground">There are no facet values on the canvas yet.</p>
        ) : (
          <div className="min-w-0 space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="min-w-0 space-y-2">
                <Label htmlFor="bulk-field">Field</Label>
                <Select value={fieldLabel} onValueChange={chooseField}>
                  <SelectTrigger id="bulk-field" className="w-full"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {available.map(({ field }) => (
                      <SelectItem key={field.label} value={field.label}>{field.label}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="min-w-0 space-y-2">
                <Label htmlFor="bulk-from">Current value</Label>
                <Select value={from} onValueChange={value => { setFrom(value); setExcluded(new Set()) }}>
                  <SelectTrigger id="bulk-from" className="w-full"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {current.values.map(({ value, count }) => (
                      <SelectItem key={value} value={value}>{value} ({count})</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="space-y-2">
              <Label htmlFor="bulk-to">New value</Label>
              <Input id="bulk-to" value={to} onChange={event => setTo(event.target.value)} placeholder={from} />
            </div>

            <div className="space-y-2">
              <p className="text-sm font-medium" role="status">
                {chosen.length} of {usages.length} {usages.length === 1 ? "facet" : "facets"} in {specCount}{" "}
                {specCount === 1 ? "specification" : "specifications"} will change
              </p>
              <ul className="max-h-64 divide-y divide-border overflow-y-auto rounded-md border border-border">
                {usages.map(({ node, specs }) => (
                  <li key={node.id}>
                    <label className="flex cursor-pointer items-start gap-3 px-3 py-2 hover:bg-muted/40">
                      <Checkbox
                        className="mt-0.5"
                        checked={!excluded.has(node.id)}
                        onCheckedChange={checked => toggle(node.id, checked === true)}
                      />
                      <span className="min-w-0 text-sm">
                        <span className="block truncate">{nodeText(node) || nodeTypeLabel(node.type)}</span>
                        <span className="block text-xs text-muted-foreground">
                          {specs.length > 0
                            ? specs.map(spec => nodeText(spec) || "Untitled specification").join(", ")
                            : "Not connected to a specification"}
                        </span>
                      </span>
                    </label>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        )}

        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button
            disabled={!canApply}
            onClick={() => {
              if (!current) return
              onApply(replaceValue(nodes, edges, current.field, from, to, new Set(chosen.map(({ node }) => node.id))))
              onClose()
            }}
          >
            Change
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
