"use client"

import { useState } from "react"
import { FileText, Upload, X } from "lucide-react"
import { BulkEditorModal } from "@/components/enumeration-editors/bulk-modal"
import { EnumerationChipsEditor } from "@/components/enumeration-editors/chips-editor"
import { EnumerationImportDialog } from "@/components/enumeration-editors/import-dialog"
import { EnumerationListEditor } from "@/components/enumeration-editors/list-editor"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { describeRestriction } from "@/lib/field-restrictions"
import type { RestrictionNodeData } from "@/lib/graph-types"

interface RestrictionEditorProps {
  data: Partial<RestrictionNodeData>
  onChange: (field: string, value: any) => void
  /** Keeps element ids unique when the inspector shows more than one restriction. */
  idPrefix?: string
  /** For names and codes, which have no numeric bounds. */
  textOnly?: boolean
}

const TYPES = [["enumeration", "Enumeration"], ["pattern", "Pattern"], ["bounds", "Bounds"], ["length", "Length"]] as const

/** Edits one restriction: that of a restriction node, or that of a facet field. */
export function RestrictionEditor({ data, onChange, idPrefix = "restriction", textOnly = false }: RestrictionEditorProps) {
  const [enumerationMode, setEnumerationMode] = useState<"chips" | "list">("chips")
  const [showImportDialog, setShowImportDialog] = useState(false)
  const [showBulkModal, setShowBulkModal] = useState(false)
  const alternativePatterns = data.alternativePatterns ?? []
  // One xs:restriction cannot hold two constraints of the same type side by side
  const types = TYPES.filter(([type]) =>
    type === data.restrictionType
    || (!(textOnly && type === "bounds") && !data.additional?.some(part => part.restrictionType === type)))

  return (
    <>
      <div className="space-y-2">
        <Label htmlFor={`${idPrefix}-type`} className="text-sidebar-foreground">
          Restriction Type
        </Label>
        <Select
          value={data.restrictionType || ""}
          onValueChange={(value) => onChange("restrictionType", value)}
        >
          <SelectTrigger id={`${idPrefix}-type`} className="bg-input border-border text-foreground font-mono">
            <SelectValue placeholder="Select restriction type" />
          </SelectTrigger>
          <SelectContent>
            {types.map(([type, label]) => <SelectItem key={type} value={type}>{label}</SelectItem>)}
          </SelectContent>
        </Select>
      </div>

      {data.restrictionType === "enumeration" && (
        <div className="space-y-4">
          {/* View selector */}
          <Tabs value={enumerationMode} onValueChange={(value) => setEnumerationMode(value as "chips" | "list")} className="w-full">
            <TabsList className="grid w-full grid-cols-2 min-w-0">
              <TabsTrigger value="chips" className="min-w-0">
                Chips ({data.values?.length || 0})
              </TabsTrigger>
              <TabsTrigger value="list" className="min-w-0">
                List
              </TabsTrigger>
            </TabsList>

            <TabsContent value="chips" className="mt-4">
              <EnumerationChipsEditor
                values={data.values || []}
                onChange={(values) => onChange("values", values)}
              />
            </TabsContent>

            <TabsContent value="list" className="mt-4">
              <EnumerationListEditor
                values={data.values || []}
                onChange={(values) => onChange("values", values)}
              />
            </TabsContent>
          </Tabs>

          {/* Action buttons */}
          <div className="flex gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setShowImportDialog(true)}
            >
              <Upload className="h-4 w-4 mr-1" />
              Import Values
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setShowBulkModal(true)}
            >
              <FileText className="h-4 w-4 mr-1" />
              Bulk Edit
            </Button>
          </div>
        </div>
      )}

      {data.restrictionType === "pattern" && (
        <div className="space-y-2">
          <Label htmlFor={`${idPrefix}-pattern`} className="text-sidebar-foreground">
            Pattern (Regex)
          </Label>
          <Input
            id={`${idPrefix}-pattern`}
            value={data.pattern || ""}
            onChange={(e) => onChange("pattern", e.target.value)}
            placeholder="[A-Z][0-9]+"
            className="bg-input border-border text-foreground font-mono"
          />
          {alternativePatterns.map((pattern, index) => (
            <div key={index} className="flex items-center gap-1.5">
              <Input
                aria-label={`Alternative pattern ${index + 1}`}
                value={pattern}
                onChange={(e) => onChange("alternativePatterns", alternativePatterns.map((other, i) => i === index ? e.target.value : other))}
                className="bg-input border-border text-foreground font-mono"
              />
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-8 w-8 p-0"
                aria-label={`Remove alternative pattern ${index + 1}`}
                onClick={() => onChange("alternativePatterns", alternativePatterns.filter((_, i) => i !== index))}
              >
                <X className="h-3.5 w-3.5" />
              </Button>
            </div>
          ))}
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => onChange("alternativePatterns", [...alternativePatterns, ""])}
          >
            Or another pattern
          </Button>
        </div>
      )}

      {data.restrictionType === "bounds" && (
        <div className="grid grid-cols-2 gap-2">
          <div className="space-y-2">
            <Label htmlFor={`${idPrefix}-min`} className="text-sidebar-foreground">
              Min Value
            </Label>
            <Input
              id={`${idPrefix}-min`}
              value={data.minValue || ""}
              onChange={(e) => onChange("minValue", e.target.value)}
              placeholder="0"
              className="bg-input border-border text-foreground"
            />
            <label className="flex items-center gap-2 text-xs text-muted-foreground">
              <Checkbox
                checked={data.minExclusive === true}
                onCheckedChange={(checked) => onChange("minExclusive", checked === true ? true : undefined)}
              />
              Exclude this value
            </label>
          </div>
          <div className="space-y-2">
            <Label htmlFor={`${idPrefix}-max`} className="text-sidebar-foreground">
              Max Value
            </Label>
            <Input
              id={`${idPrefix}-max`}
              value={data.maxValue || ""}
              onChange={(e) => onChange("maxValue", e.target.value)}
              placeholder="100"
              className="bg-input border-border text-foreground"
            />
            <label className="flex items-center gap-2 text-xs text-muted-foreground">
              <Checkbox
                checked={data.maxExclusive === true}
                onCheckedChange={(checked) => onChange("maxExclusive", checked === true ? true : undefined)}
              />
              Exclude this value
            </label>
          </div>
        </div>
      )}

      {data.restrictionType === "length" && (
        <div className="grid grid-cols-2 gap-2">
          <div className="space-y-2">
            <Label htmlFor={`${idPrefix}-min-length`} className="text-sidebar-foreground">
              Min Length
            </Label>
            <Input
              id={`${idPrefix}-min-length`}
              value={data.minLength || ""}
              onChange={(e) => onChange("minLength", e.target.value)}
              placeholder="1"
              className="bg-input border-border text-foreground"
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor={`${idPrefix}-max-length`} className="text-sidebar-foreground">
              Max Length
            </Label>
            <Input
              id={`${idPrefix}-max-length`}
              value={data.maxLength || ""}
              onChange={(e) => onChange("maxLength", e.target.value)}
              placeholder="255"
              className="bg-input border-border text-foreground"
            />
          </div>
        </div>
      )}

      {data.additional && data.additional.length > 0 && (
        <div className="space-y-1.5">
          <Label className="text-sidebar-foreground">And</Label>
          {data.additional.map((part, index) => (
            <div key={index} className="flex items-center justify-between gap-2 rounded-md border border-border px-2 py-1 text-xs">
              <span className="font-mono text-foreground break-all">{describeRestriction(part)}</span>
              <button
                type="button"
                aria-label={`Remove ${describeRestriction(part)}`}
                className="rounded-sm text-muted-foreground hover:text-destructive"
                onClick={() => {
                  const rest = data.additional!.filter((_, i) => i !== index)
                  onChange("additional", rest.length > 0 ? rest : undefined)
                }}
              >
                <X className="h-3 w-3" />
              </button>
            </div>
          ))}
          <p className="text-xs text-muted-foreground">These constraints came with the imported file and have to hold as well.</p>
        </div>
      )}

      {/* Import Dialog */}
      {showImportDialog && (
        <EnumerationImportDialog
          onImport={(values) => {
            onChange("values", values)
            setShowImportDialog(false)
          }}
          onClose={() => setShowImportDialog(false)}
        />
      )}

      {/* Bulk Editor Modal */}
      {showBulkModal && (
        <BulkEditorModal
          values={data.values || []}
          onChange={(values) => onChange("values", values)}
          onImport={(importedValues) => onChange("values", importedValues)}
          open={showBulkModal}
          onOpenChange={setShowBulkModal}
        />
      )}
    </>
  )
}
