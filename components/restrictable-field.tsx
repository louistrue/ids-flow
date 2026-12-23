"use client"

import type { ReactNode } from "react"
import { Filter } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Label } from "@/components/ui/label"
import { RestrictionEditor } from "@/components/restriction-editor"
import { getFieldRestriction, withFieldRestriction } from "@/lib/field-restrictions"
import type { RestrictionNodeData } from "@/lib/graph-types"

interface RestrictableFieldProps {
  /** Data of the facet node the field belongs to. */
  data: Record<string, any>
  field: string
  label: string
  onChange: (field: string, value: any) => void
  /** The control for one exact value, shown while the field has no restriction. */
  children: ReactNode
}

/**
 * A facet field that takes one exact value or a restriction: a list, a pattern, a length.
 * Switching to a restriction starts from the current value, and switching back keeps the
 * first listed one.
 */
export function RestrictableField({ data, field, label, onChange, children }: RestrictableFieldProps) {
  const restriction = getFieldRestriction(data, field)

  const setRestriction = (next?: RestrictionNodeData) =>
    onChange("fieldRestrictions", withFieldRestriction(data, field, next).fieldRestrictions)

  if (!restriction) {
    return (
      <div className="space-y-2">
        {children}
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="h-6 px-1.5 text-[11px] text-muted-foreground"
          aria-label={`${label}: allow several values or a pattern`}
          onClick={() => {
            const text = typeof data[field] === "string" ? data[field].trim() : ""
            // Earlier versions stored "None" for no predefined type
            const current = field === "predefinedType" && text === "None" ? "" : text
            setRestriction({ restrictionType: "enumeration", values: current ? [current] : [] })
            onChange(field, "")
          }}
        >
          <Filter className="h-3 w-3 mr-1" />
          Several values or a pattern
        </Button>
      </div>
    )
  }

  return (
    <fieldset className="space-y-3 rounded-lg border border-border p-2.5" aria-label={`${label} restriction`}>
      <div className="flex items-center justify-between gap-2">
        <Label className="text-sidebar-foreground">{label}</Label>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="h-6 px-1.5 text-[11px] text-muted-foreground"
          onClick={() => {
            onChange(field, restriction.values?.[0] ?? "")
            setRestriction(undefined)
          }}
        >
          Use one exact value
        </Button>
      </div>
      <RestrictionEditor
        idPrefix={field}
        data={restriction}
        textOnly
        onChange={(key, value) => setRestriction({ ...restriction, [key]: value })}
      />
    </fieldset>
  )
}
