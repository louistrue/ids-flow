"use client"

import React, { useState, useEffect, useRef, useContext, createContext } from "react"
import { Card } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { ScrollArea } from "@/components/ui/scroll-area"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import type { Node } from "@xyflow/react"
import type { NodeData, GraphNode, GraphEdge } from "@/lib/graph-types"
import { Textarea } from "@/components/ui/textarea"
import { Upload, FileText, X } from "lucide-react"
import { EnumerationChipsEditor } from "@/components/enumeration-editors/chips-editor"
import { EnumerationListEditor } from "@/components/enumeration-editors/list-editor"
import { BulkEditorModal } from "@/components/enumeration-editors/bulk-modal"
import { EnumerationImportDialog } from "@/components/enumeration-editors/import-dialog"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Separator } from "@/components/ui/separator"
import { SearchableSelect, type SearchableSelectOption } from "@/components/ui/searchable-select"
import { CollapsibleSection } from "@/components/ui/collapsible-section"
import { BsddLookupDialog } from "@/components/bsdd-lookup-dialog"
import {
  getPredefinedTypesForEntityAsync,
  getPropertiesForPropertySet,
  getExpectedDataTypesForProperty,
  getExpectedDataTypesForPropertyAsync,
  getAllSimpleTypes,
  getAllPropertySets,
  getAllEntities,
  getPropertySetsForEntityAsync,
  getAttributesForEntity,
  type IFCVersion,
} from "@/lib/ifc-schema"
import { formatEntityNames, getEntityContext } from "@/lib/graph-utils"
import { getEntityNames } from "@/lib/spec-facets"
import {
  getCustomPropertySets,
  addCustomPropertySet,
  addCustomProperty,
  getCustomProperties,
  isCustomPropertySet,
  type CustomPropertySet
} from "@/lib/custom-schema-store"
import type { ValidationState } from "@/lib/use-ids-validation"
import type { ValidationIssue } from "@/lib/ids-client-validation"
import { cn } from "@/lib/utils"
import { CheckCircle2, XCircle, AlertCircle, Loader2, RefreshCw, MousePointerClick, Info, Zap, PlusCircle, Link2, Eye, ExternalLink, BookOpen, Filter, Locate, Search } from "lucide-react"

// Active field-highlight request from a clicked validation error. `field` is the
// data field to flash/scroll to; `nonce` lets a repeat click re-trigger it.
type ActiveIssueField = { nodeId: string; field?: string; nonce: number } | null

interface FieldIssueInfo {
  severity: "error" | "warning"
  message: string
}

// Context so individual field blocks can pick up their own validation issue
// (red ring + inline message) and the scroll-to/flash request without every
// *Fields component threading the props through. Scoped to the selected node.
const FieldIssueContext = createContext<{
  errors: Record<string, FieldIssueInfo>
  active: { field?: string; nonce: number } | null
}>({ errors: {}, active: null })

/**
 * Wraps a single inspector field so it reacts to the selected node's validation
 * issues: rings the control (red for errors, amber for warnings), shows the
 * issue message inline, and — when the user clicks the matching audit error —
 * scrolls the field into view and plays a one-shot flash. Reads everything from
 * {@link FieldIssueContext}, so callers only pass the field key.
 *
 * @param field - The data field this block edits (e.g. `"dataType"`), matched
 *   against the active node's issues and the jump-to-field request.
 */
function FieldIssueWrap({ field, children }: { field: string; children: React.ReactNode }) {
  const { errors, active } = useContext(FieldIssueContext)
  const info = errors[field]
  const ref = useRef<HTMLDivElement>(null)
  const isActive = active?.field === field
  const nonce = active?.nonce

  useEffect(() => {
    if (!isActive || !ref.current) return
    const el = ref.current
    el.scrollIntoView({ behavior: "smooth", block: "center" })
    el.classList.remove("field-flash")
    // Force reflow so re-adding the class restarts the animation on repeat clicks.
    void el.offsetWidth
    el.classList.add("field-flash")
  }, [isActive, nonce])

  return (
    <div
      ref={ref}
      className={cn(
        "rounded-lg transition-all",
        // ring-inset keeps the highlight inside the box so it never bleeds past
        // the panel edge and gets clipped. No negative margin for the same
        // reason. Padding only appears in the error state (a deliberate focus
        // cue), so unaffected fields stay flush with the rest of the form.
        info && "p-2.5 ring-1 ring-inset",
        info?.severity === "error" && "bg-red-500/[0.06] ring-red-500/30",
        info?.severity === "warning" && "bg-amber-500/[0.06] ring-amber-500/30",
      )}
    >
      {children}
      {info && (
        <p
          className={cn(
            "mt-2 flex items-start gap-1.5 text-[11px] font-medium leading-snug",
            info.severity === "error"
              ? "text-red-600 dark:text-red-400"
              : "text-amber-600 dark:text-amber-400",
          )}
        >
          {info.severity === "error" ? (
            <XCircle className="mt-px h-3.5 w-3.5 flex-shrink-0" />
          ) : (
            <AlertCircle className="mt-px h-3.5 w-3.5 flex-shrink-0" />
          )}
          <span>{info.message}</span>
        </p>
      )}
    </div>
  )
}

interface InspectorPanelProps {
  selectedNode: Node<any> | null
  onUpdateNode: (nodeId: string, data: any) => void
  validationState?: ValidationState
  onValidateNow?: () => void
  isValidating?: boolean
  isValidationDisabled?: boolean
  ifcVersion?: IFCVersion
  nodes: GraphNode[]
  edges: GraphEdge[]
  onConvertValueToRestriction?: (facetNodeId: string, fieldName: string, values: string[]) => void
  /** Jump to + select the node a validation issue points at. */
  onIssueSelect?: (nodeId: string, field?: string) => void
  /** Field the user asked to jump to (drives the inspector scroll/flash). */
  activeIssueField?: ActiveIssueField
}

// Module-level cache for inspector schema lookups. Each field component's
// useEffect runs fresh whenever the selected node changes (because React
// unmounts the previous field component), and the schema fetchers do real
// work (or worse, an async network/disk hop). Without this cache, every
// click on a Property/Attribute/Entity node re-loads the same data and the
// inspector flickers through "(Loading...)" — perceived as selection lag.
const inspectorCache = new Map<string, Promise<unknown>>()
async function cachedLoad<T>(key: string, loader: () => Promise<T>): Promise<T> {
  const existing = inspectorCache.get(key) as Promise<T> | undefined
  if (existing) return existing
  const promise = loader().catch((err) => {
    inspectorCache.delete(key) // Don't cache failures — retry next time
    throw err
  })
  inspectorCache.set(key, promise)
  return promise
}

// Parse a bracketed list like "[R60, R90, R120]" into ["R60", "R90", "R120"].
// Returns null when the input is not in bracketed form, so callers can keep
// treating it as a single value.
export function parseBracketedValueList(input: string): string[] | null {
  if (typeof input !== 'string') return null
  const trimmed = input.trim()
  if (!trimmed.startsWith('[') || !trimmed.endsWith(']')) return null
  const inner = trimmed.slice(1, -1)
  const parts = inner
    .split(',')
    .map((part) => part.trim().replace(/^['"]|['"]$/g, ''))
    .filter(Boolean)
  return parts
}

// Inline button shown beneath a value Input. When the user has typed a
// bracketed list, offers a one-click conversion that creates an enumeration
// restriction node wired between the facet and the spec it feeds.
function ConvertToRestrictionHint({
  value,
  onConvert,
}: {
  value: string
  onConvert: (values: string[]) => void
}) {
  const parsed = parseBracketedValueList(value)
  if (!parsed || parsed.length < 2) return null
  return (
    <div className="flex items-center justify-between gap-2 rounded-md border border-dashed border-accent/40 bg-accent/5 px-2 py-1.5">
      <span className="text-[11px] text-muted-foreground">
        {parsed.length} values detected. Convert to a Restriction node?
      </span>
      <Button
        type="button"
        variant="secondary"
        size="sm"
        className="h-6 px-2 text-[11px]"
        onClick={() => onConvert(parsed)}
      >
        <Filter className="h-3 w-3 mr-1" />
        Make Restriction
      </Button>
    </div>
  )
}

// Helper function to check if a facet node is in the requirements section
function isInRequirementsSection(nodeId: string, edges: GraphEdge[]): boolean {
  // Check if this node (or a restriction node it's connected to) targets a spec's requirements handle
  const directEdge = edges.find(e => e.source === nodeId)
  if (directEdge?.targetHandle === 'requirements') {
    return true
  }

  // Check if connected through a restriction node
  const restrictionEdge = edges.find(e => e.source === nodeId)
  if (restrictionEdge) {
    const finalEdge = edges.find(e => e.source === restrictionEdge.target)
    if (finalEdge?.targetHandle === 'requirements') {
      return true
    }
  }

  return false
}

// Cardinality selector component for requirement facets
function CardinalitySelector({ value, onChange }: { value?: string; onChange: (value: string) => void }) {
  return (
    <div className="space-y-2">
      <Label htmlFor="cardinality" className="text-sidebar-foreground">
        Cardinality
      </Label>
      <Select
        value={value || "required"}
        onValueChange={onChange}
      >
        <SelectTrigger className="bg-input border-border text-foreground">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="required">
            <div className="flex items-center gap-2">
              <Badge variant="default" className="text-xs">Required</Badge>
              <span className="text-xs text-muted-foreground">Must have this</span>
            </div>
          </SelectItem>
          <SelectItem value="optional">
            <div className="flex items-center gap-2">
              <Badge variant="secondary" className="text-xs">Optional</Badge>
              <span className="text-xs text-muted-foreground">May have this</span>
            </div>
          </SelectItem>
          <SelectItem value="prohibited">
            <div className="flex items-center gap-2">
              <Badge variant="destructive" className="text-xs">Prohibited</Badge>
              <span className="text-xs text-muted-foreground">Must not have this</span>
            </div>
          </SelectItem>
        </SelectContent>
      </Select>
      <p className="text-xs text-muted-foreground">
        Defines whether this requirement is required, optional, or prohibited
      </p>
    </div>
  )
}

export function InspectorPanel({
  selectedNode,
  onUpdateNode,
  validationState,
  onValidateNow,
  isValidating = false,
  isValidationDisabled = false,
  ifcVersion = "IFC4X3_ADD2",
  nodes,
  edges,
  onConvertValueToRestriction,
  onIssueSelect,
  activeIssueField
}: InspectorPanelProps) {
  if (!selectedNode) {
    return (
      <Card className="h-full rounded-none border-l border-border bg-sidebar flex flex-col overflow-hidden">
        <ScrollArea className="flex-1 min-h-0">
          <div className="p-2 space-y-3">
            {/* Header */}
            <div className="text-center space-y-2">
              <div className="flex justify-center">
                <div className="h-12 w-12 rounded-xl bg-gradient-to-br from-blue-500/20 to-purple-500/20 flex items-center justify-center border border-blue-500/20">
                  <Eye className="h-6 w-6 text-blue-500" />
                </div>
              </div>
              <div className="space-y-0.5">
                <h3 className="text-sm font-semibold text-sidebar-foreground">
                  No Selection
                </h3>
                <p className="text-xs text-muted-foreground">
                  Click a node on the canvas
                </p>
              </div>
            </div>

            <Separator />

            {/* Quick Start Guide */}
            <div className="space-y-2">
              <div className="flex items-center gap-1.5">
                <Zap className="h-3.5 w-3.5 text-yellow-500" />
                <h4 className="text-xs font-semibold text-sidebar-foreground">Quick Start</h4>
              </div>
              <div className="space-y-1.5">
                <div className="flex gap-2 p-2 rounded-md bg-accent/5 border border-border/50">
                  <PlusCircle className="h-4 w-4 text-green-500 flex-shrink-0 mt-0.5" />
                  <div>
                    <p className="text-xs font-medium text-sidebar-foreground">Add Nodes</p>
                    <p className="text-[11px] text-muted-foreground leading-snug">
                      Click nodes from the palette
                    </p>
                  </div>
                </div>
                <div className="flex gap-2 p-2 rounded-md bg-accent/5 border border-border/50">
                  <MousePointerClick className="h-4 w-4 text-blue-500 flex-shrink-0 mt-0.5" />
                  <div>
                    <p className="text-xs font-medium text-sidebar-foreground">Select & Inspect</p>
                    <p className="text-[11px] text-muted-foreground leading-snug">
                      Click nodes to edit properties
                    </p>
                  </div>
                </div>
                <div className="flex gap-2 p-2 rounded-md bg-accent/5 border border-border/50">
                  <Link2 className="h-4 w-4 text-purple-500 flex-shrink-0 mt-0.5" />
                  <div>
                    <p className="text-xs font-medium text-sidebar-foreground">Connect Nodes</p>
                    <p className="text-[11px] text-muted-foreground leading-snug">
                      Drag from ports to connect
                    </p>
                  </div>
                </div>
              </div>
            </div>

            <Separator />

            {/* Node Types */}
            <div className="space-y-2">
              <div className="flex items-center gap-1.5">
                <Info className="h-3.5 w-3.5 text-blue-500" />
                <h4 className="text-xs font-semibold text-sidebar-foreground">Available Facets</h4>
              </div>
              <div className="grid grid-cols-2 gap-1.5 text-[11px]">
                <div className="p-1.5 rounded bg-purple-500/10 border border-purple-500/20">
                  <p className="font-medium text-purple-700 dark:text-purple-400">Specification</p>
                </div>
                <div className="p-1.5 rounded bg-blue-500/10 border border-blue-500/20">
                  <p className="font-medium text-blue-700 dark:text-blue-400">Entity</p>
                </div>
                <div className="p-1.5 rounded bg-green-500/10 border border-green-500/20">
                  <p className="font-medium text-green-700 dark:text-green-400">Property</p>
                </div>
                <div className="p-1.5 rounded bg-yellow-500/10 border border-yellow-500/20">
                  <p className="font-medium text-yellow-700 dark:text-yellow-400">Attribute</p>
                </div>
                <div className="p-1.5 rounded bg-orange-500/10 border border-orange-500/20">
                  <p className="font-medium text-orange-700 dark:text-orange-400">Classification</p>
                </div>
                <div className="p-1.5 rounded bg-pink-500/10 border border-pink-500/20">
                  <p className="font-medium text-pink-700 dark:text-pink-400">Material</p>
                </div>
                <div className="p-1.5 rounded bg-indigo-500/10 border border-indigo-500/20">
                  <p className="font-medium text-indigo-700 dark:text-indigo-400">Part Of</p>
                </div>
                <div className="p-1.5 rounded bg-red-500/10 border border-red-500/20">
                  <p className="font-medium text-red-700 dark:text-red-400">Restriction</p>
                </div>
              </div>
            </div>

            <Separator />

            {/* Tips */}
            <div className="space-y-1.5">
              <h4 className="text-xs font-semibold text-sidebar-foreground">Tips</h4>
              <div className="space-y-1 text-[11px] text-muted-foreground">
                <p className="flex items-start gap-1.5">
                  <span className="text-accent">•</span>
                  <span><kbd className="px-1 py-0.5 rounded bg-accent/10 border border-border text-[10px] font-mono">⌘/Ctrl+Z</kbd> to undo</span>
                </p>
                <p className="flex items-start gap-1.5">
                  <span className="text-accent">•</span>
                  <span><kbd className="px-1 py-0.5 rounded bg-accent/10 border border-border text-[10px] font-mono">⌘/Ctrl</kbd> + click for multi-select</span>
                </p>
                <p className="flex items-start gap-1.5">
                  <span className="text-accent">•</span>
                  <span><kbd className="px-1 py-0.5 rounded bg-accent/10 border border-border text-[10px] font-mono">⌘/Ctrl+D</kbd> to duplicate, <kbd className="px-1 py-0.5 rounded bg-accent/10 border border-border text-[10px] font-mono">⌘/Ctrl+C</kbd>/<kbd className="px-1 py-0.5 rounded bg-accent/10 border border-border text-[10px] font-mono">⌘/Ctrl+V</kbd> to copy &amp; paste</span>
                </p>
              </div>
            </div>

            <Separator />

            {/* Learning Resources */}
            <div className="space-y-2">
              <div className="flex items-center gap-1.5">
                <BookOpen className="h-3.5 w-3.5 text-blue-500" />
                <h4 className="text-xs font-semibold text-sidebar-foreground">Learn More</h4>
              </div>
              <div className="space-y-1.5">
                <a
                  href="https://learn-ids.lt.plus/en/ids/overview"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center gap-2 p-2 rounded-md bg-accent/5 border border-border/50 hover:bg-accent/10 transition-colors group"
                >
                  <BookOpen className="h-3.5 w-3.5 text-blue-500 flex-shrink-0" />
                  <span className="text-xs font-medium text-sidebar-foreground group-hover:text-blue-500 transition-colors truncate">
                    IDS Course
                  </span>
                  <ExternalLink className="h-3 w-3 text-muted-foreground flex-shrink-0" />
                </a>
                <a
                  href="https://idslight.com"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center gap-2 p-2 rounded-md bg-accent/5 border border-border/50 hover:bg-accent/10 transition-colors group"
                >
                  <ExternalLink className="h-3.5 w-3.5 text-green-500 flex-shrink-0" />
                  <span className="text-xs font-medium text-sidebar-foreground group-hover:text-green-500 transition-colors truncate">
                    IDS Light
                  </span>
                  <ExternalLink className="h-3 w-3 text-muted-foreground flex-shrink-0" />
                </a>
                <a
                  href="https://github.com/buildingSMART/IDS/blob/development/Documentation/UserManual/README.md"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center gap-2 p-2 rounded-md bg-accent/5 border border-border/50 hover:bg-accent/10 transition-colors group"
                >
                  <ExternalLink className="h-3.5 w-3.5 text-indigo-500 flex-shrink-0" />
                  <span className="text-xs font-medium text-sidebar-foreground group-hover:text-indigo-500 transition-colors truncate">
                    bSI IDS Manual
                  </span>
                  <ExternalLink className="h-3 w-3 text-muted-foreground flex-shrink-0" />
                </a>
              </div>
            </div>
          </div>
        </ScrollArea>
      </Card>
    )
  }

  const handleChange = (field: string, value: any) => {
    onUpdateNode(selectedNode.id, { [field]: value })
  }

  // Validation issues that belong to the selected node, indexed by field, so
  // each field block can ring itself and the jump-to-field flash can target it.
  const clientIssues = validationState?.clientIssues ?? []
  const selectedNodeIssues = clientIssues.filter((i) => i.nodeId === selectedNode.id)
  const fieldErrors: Record<string, FieldIssueInfo> = {}
  for (const issue of selectedNodeIssues) {
    if (issue.field && !fieldErrors[issue.field]) {
      fieldErrors[issue.field] = { severity: issue.severity, message: issue.message }
    }
  }
  const fieldActive =
    activeIssueField && activeIssueField.nodeId === selectedNode.id
      ? { field: activeIssueField.field, nonce: activeIssueField.nonce }
      : null

  return (
    <Card className="h-full rounded-none border-l border-border bg-sidebar flex flex-col overflow-hidden">
      <ScrollArea className="flex-1 min-h-0">
        <div className="p-2 space-y-3 min-w-0">
          {/* Node type indicator with validation */}
          <div className="flex items-center justify-between gap-2 pb-2 border-b border-sidebar-border">
            <span className="text-xs font-medium text-sidebar-foreground capitalize">{selectedNode.type}</span>
            {validationState && (
              <ValidationBadge
                validationState={validationState}
                onValidateNow={onValidateNow}
                isValidating={isValidating}
                isDisabled={isValidationDisabled}
              />
            )}
          </div>
          {/* Validation Issues (if any) */}
          {clientIssues.length > 0 && (
            <ValidationIssues
              issues={clientIssues}
              selectedNodeId={selectedNode.id}
              onIssueSelect={onIssueSelect}
            />
          )}
          {/* Node Properties */}
          <FieldIssueContext.Provider value={{ errors: fieldErrors, active: fieldActive }}>
            {selectedNode.type === "spec" && <SpecificationFields node={selectedNode} onChange={handleChange} ifcVersion={ifcVersion} />}
            {selectedNode.type === "entity" && <EntityFields node={selectedNode} onChange={handleChange} ifcVersion={ifcVersion} nodes={nodes} edges={edges} />}
            {selectedNode.type === "property" && <PropertyFields node={selectedNode} onChange={handleChange} ifcVersion={ifcVersion} nodes={nodes} edges={edges} onConvertValueToRestriction={onConvertValueToRestriction} />}
            {selectedNode.type === "attribute" && <AttributeFields node={selectedNode} onChange={handleChange} ifcVersion={ifcVersion} nodes={nodes} edges={edges} onConvertValueToRestriction={onConvertValueToRestriction} />}
            {selectedNode.type === "classification" && <ClassificationFields node={selectedNode} onChange={handleChange} ifcVersion={ifcVersion} nodes={nodes} edges={edges} onConvertValueToRestriction={onConvertValueToRestriction} />}
            {selectedNode.type === "material" && <MaterialFields node={selectedNode} onChange={handleChange} ifcVersion={ifcVersion} nodes={nodes} edges={edges} onConvertValueToRestriction={onConvertValueToRestriction} />}
            {selectedNode.type === "partOf" && <PartOfFields node={selectedNode} onChange={handleChange} ifcVersion={ifcVersion} nodes={nodes} edges={edges} />}
            {selectedNode.type === "restriction" && <RestrictionFields node={selectedNode} onChange={handleChange} ifcVersion={ifcVersion} />}
          </FieldIssueContext.Provider>
        </div>
      </ScrollArea>
    </Card>
  )
}

function SpecificationFields({ node, onChange, ifcVersion }: { node: Node<any>; onChange: (field: string, value: any) => void; ifcVersion: IFCVersion }) {
  const data = node.data as any // Type assertion for now
  return (
    <>
      <div className="space-y-2">
        <Label htmlFor="name" className="text-sidebar-foreground">
          Name
        </Label>
        <Input
          id="name"
          value={data.name || ""}
          onChange={(e) => onChange("name", e.target.value)}
          className="bg-input border-border text-foreground"
        />
      </div>
      <div className="space-y-2">
        <Label htmlFor="ifcVersion" className="text-sidebar-foreground">
          IFC Version
        </Label>
        <Select value={data.ifcVersion || "IFC4X3_ADD2"} onValueChange={(value) => onChange("ifcVersion", value)}>
          <SelectTrigger className="bg-input border-border text-foreground">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="IFC2X3">IFC2x3</SelectItem>
            <SelectItem value="IFC4">IFC4</SelectItem>
            <SelectItem value="IFC4X3_ADD2">IFC4X3 ADD2</SelectItem>
          </SelectContent>
        </Select>
      </div>
      <div className="space-y-2">
        <Label htmlFor="description" className="text-sidebar-foreground">
          Description
        </Label>
        <Textarea
          id="description"
          value={data.description || ""}
          onChange={(e) => onChange("description", e.target.value)}
          className="bg-input border-border text-foreground min-h-[80px]"
        />
      </div>
      <div className="space-y-2">
        <Label htmlFor="applicabilityCardinality" className="text-sidebar-foreground">
          Applicability Cardinality
        </Label>
        <Select
          value={data.applicabilityCardinality || "required"}
          onValueChange={(value) => onChange("applicabilityCardinality", value)}
        >
          <SelectTrigger className="bg-input border-border text-foreground">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="required">
              <div className="flex items-center gap-2">
                <Badge variant="default" className="text-xs">Required</Badge>
                <span className="text-xs text-muted-foreground">At least one must exist</span>
              </div>
            </SelectItem>
            <SelectItem value="optional">
              <div className="flex items-center gap-2">
                <Badge variant="secondary" className="text-xs">Optional</Badge>
                <span className="text-xs text-muted-foreground">May or may not exist</span>
              </div>
            </SelectItem>
            <SelectItem value="prohibited">
              <div className="flex items-center gap-2">
                <Badge variant="destructive" className="text-xs">Prohibited</Badge>
                <span className="text-xs text-muted-foreground">Must not exist</span>
              </div>
            </SelectItem>
          </SelectContent>
        </Select>
        <p className="text-xs text-muted-foreground">
          Defines whether matching entities are required, optional, or prohibited in the model
        </p>
      </div>

      <CollapsibleSection title="IDS Metadata (Optional)">
        <div className="space-y-2">
          <Label htmlFor="identifier" className="text-sidebar-foreground text-xs">
            Identifier
          </Label>
          <Input
            id="identifier"
            value={data.identifier || ""}
            onChange={(e) => onChange("identifier", e.target.value)}
            placeholder="Machine-readable ID"
            className="bg-input border-border text-foreground font-mono text-sm"
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="version" className="text-sidebar-foreground text-xs">
            Version
          </Label>
          <Input
            id="version"
            value={data.version || ""}
            onChange={(e) => onChange("version", e.target.value)}
            placeholder="e.g., 1.0.0"
            className="bg-input border-border text-foreground"
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="copyright" className="text-sidebar-foreground text-xs">
            Copyright
          </Label>
          <Input
            id="copyright"
            value={data.copyright || ""}
            onChange={(e) => onChange("copyright", e.target.value)}
            placeholder="e.g., © 2024 Company Name"
            className="bg-input border-border text-foreground"
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="purpose" className="text-sidebar-foreground text-xs">
            Purpose
          </Label>
          <Input
            id="purpose"
            value={data.purpose || ""}
            onChange={(e) => onChange("purpose", e.target.value)}
            placeholder="e.g., Fire Safety Compliance"
            className="bg-input border-border text-foreground"
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="milestone" className="text-sidebar-foreground text-xs">
            Milestone
          </Label>
          <Input
            id="milestone"
            value={data.milestone || ""}
            onChange={(e) => onChange("milestone", e.target.value)}
            placeholder="e.g., Design Development"
            className="bg-input border-border text-foreground"
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="instructions" className="text-sidebar-foreground text-xs">
            Instructions
          </Label>
          <Textarea
            id="instructions"
            value={data.instructions || ""}
            onChange={(e) => onChange("instructions", e.target.value)}
            placeholder="Instructions for IFC authors..."
            className="bg-input border-border text-foreground min-h-[60px]"
          />
        </div>
      </CollapsibleSection>
    </>
  )
}

function EntityFields({ node, onChange, ifcVersion, nodes, edges }: { node: Node<any>; onChange: (field: string, value: any) => void; ifcVersion: IFCVersion; nodes: GraphNode[]; edges: GraphEdge[] }) {
  const data = node.data as any // Type assertion for now
  const inRequirements = isInRequirementsSection(node.id, edges)

  // Load comprehensive entities from schema
  const [allEntities, setAllEntities] = useState<SearchableSelectOption[]>([])
  const [loading, setLoading] = useState(true)
  const [predefinedTypes, setPredefinedTypes] = useState<string[]>([])

  useEffect(() => {
    let cancelled = false
    cachedLoad(`entities:${ifcVersion}`, () => getAllEntities(ifcVersion))
      .then((entities) => {
        if (cancelled) return
        const entityOptions: SearchableSelectOption[] = entities.map((entity) => ({
          value: entity.name,
          label: entity.name,
          description: entity.description,
          category: entity.category,
        }))
        setAllEntities(entityOptions)
      })
      .catch((error) => {
        console.warn('Failed to load entities from schema:', error)
        if (!cancelled) setAllEntities([])
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [ifcVersion])

  const names = getEntityNames(data)
  const alternatives = names.slice(1)
  const namesKey = names.join(",")
  const attachedRestriction = nodes.find(
    (n) => n.type === "restriction" && edges.some((e) => e.source === node.id && e.target === n.id),
  )

  // Offer only predefined types that every listed entity has
  useEffect(() => {
    if (!namesKey) {
      setPredefinedTypes([])
      return
    }
    let cancelled = false
    Promise.all(namesKey.split(",").map((name) =>
      cachedLoad(`predefined:${ifcVersion}:${name}`, () =>
        getPredefinedTypesForEntityAsync(name, ifcVersion),
      ),
    )).then(([first, ...rest]) => {
      if (!cancelled) setPredefinedTypes(first.filter((type) => rest.every((types) => types.includes(type))))
    })
    return () => {
      cancelled = true
    }
  }, [namesKey, ifcVersion])

  const predefinedType = data.predefinedType && data.predefinedType !== "None" ? data.predefinedType : ""
  const predefinedTypeOptions =
    predefinedType && !predefinedTypes.includes(predefinedType) ? [predefinedType, ...predefinedTypes] : predefinedTypes

  return (
    <>
      <FieldIssueWrap field="name">
      <div className="space-y-2">
        <Label htmlFor="name" className="text-sidebar-foreground">
          Entity Name
          {loading && <span className="ml-2 text-xs text-muted-foreground">(Loading...)</span>}
        </Label>
        <SearchableSelect
          options={allEntities}
          value={data.name}
          onValueChange={(value) => {
            onChange("name", value)
            // Clear predefined type when entity changes since types are entity-specific
            if (value !== data.name) {
              onChange("predefinedType", "")
            }
          }}
          placeholder="Search entities..."
          searchPlaceholder="Search 876+ entities..."
          emptyText="No entities found"
          showCategories={true}
          maxHeight={400}
          disabled={loading}
        />
      </div>
      </FieldIssueWrap>
      <div className="space-y-2">
        <Label className="text-sidebar-foreground">Or any of these</Label>
        {alternatives.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {alternatives.map((name) => (
              <Badge key={name} variant="secondary" className="gap-1 font-mono text-xs">
                {name}
                <button
                  type="button"
                  aria-label={`Remove ${name}`}
                  className="rounded-sm hover:text-destructive"
                  onClick={() => onChange("alternativeNames", alternatives.filter((other) => other !== name))}
                >
                  <X className="h-3 w-3" />
                </button>
              </Badge>
            ))}
          </div>
        )}
        <SearchableSelect
          options={allEntities.filter((option) => !names.includes(option.value.toUpperCase()))}
          value=""
          onValueChange={(value) => onChange("alternativeNames", [...alternatives, value.toUpperCase()])}
          placeholder="Add another entity..."
          searchPlaceholder="Search 876+ entities..."
          emptyText="No entities found"
          showCategories={true}
          maxHeight={400}
          disabled={loading || !data.name}
        />
        <p className="text-xs text-muted-foreground">
          {attachedRestriction && (attachedRestriction.data as any).restrictionType !== "enumeration"
            ? "The attached restriction decides which entities match. The names here are not exported."
            : attachedRestriction
              ? "An element matches if it is any of these entities or of those in the attached restriction."
              : "An element matches if it is any of the listed entities."}
        </p>
      </div>
      {predefinedTypeOptions.length > 0 && (
        <div className="space-y-2">
          <Label htmlFor="predefinedType" className="text-sidebar-foreground">
            Predefined Type
          </Label>
          <Select
            value={predefinedType || "None"}
            onValueChange={(value) => onChange("predefinedType", value === "None" ? "" : value)}
          >
            <SelectTrigger className="bg-input border-border text-foreground font-mono">
              <SelectValue placeholder="Optional..." />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="None">None</SelectItem>
              {predefinedTypeOptions.map((type) => (
                <SelectItem key={type} value={type} className="font-mono">
                  {type}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      )}
      {inRequirements && (
        <>
          <p className="text-xs text-muted-foreground">
            IDS has no cardinality for entities. A required entity is always required.
          </p>
          <div className="space-y-2">
            <Label htmlFor="entity-instructions" className="text-sidebar-foreground">
              Instructions (Optional)
            </Label>
            <Input
              id="entity-instructions"
              value={data.instructions || ""}
              onChange={(e) => onChange("instructions", e.target.value)}
              placeholder="Instructions for IFC authors..."
              className="bg-input border-border text-foreground"
            />
          </div>
        </>
      )}
      {data.name && (
        <div className="flex items-center gap-2 p-2 rounded-lg bg-accent/10">
          <CheckCircle2 className="h-4 w-4 text-accent" />
          <span className="text-xs text-muted-foreground">Valid IFC entity</span>
        </div>
      )}
    </>
  )
}

function PropertyFields({ node, onChange, ifcVersion, nodes, edges, onConvertValueToRestriction }: { node: Node<any>; onChange: (field: string, value: any) => void; ifcVersion: IFCVersion; nodes: GraphNode[]; edges: GraphEdge[]; onConvertValueToRestriction?: (facetNodeId: string, fieldName: string, values: string[]) => void }) {
  const data = node.data as any // Type assertion for now
  const inRequirements = isInRequirementsSection(node.id, edges)

  // Use comprehensive property sets from the full schema
  const [propertySetOptions, setPropertySetOptions] = useState<SearchableSelectOption[]>([])
  const [allDataTypes, setAllDataTypes] = useState<any[]>([])
  const [loadedPropertySets, setLoadedPropertySets] = useState<any[]>([])
  const [loading, setLoading] = useState(true)

  // Get entity context from graph connections
  const entityContext = React.useMemo(() => {
    return getEntityContext(node.id, nodes, edges)
  }, [node.id, nodes, edges])
  const entityLabel = formatEntityNames(entityContext.entityNames)
  const entityKey = entityContext.entityNames.join(",")

  // Load property sets based on entity context. The schema lookups are
  // memoised in `inspectorCache`, so the first selection of a Property node
  // is async but subsequent selections of the same entity context resolve
  // synchronously — keeping selection snappy.
  useEffect(() => {
    let cancelled = false
    const run = async () => {
      try {
        const dataTypesPromise = cachedLoad(`simpleTypes:${ifcVersion}`, () =>
          getAllSimpleTypes(ifcVersion),
        )
        // One lookup per entity: the facet applies to any of them
        const psetsPromise = entityKey
          ? Promise.all(entityKey.split(",").map((entityName) =>
              cachedLoad(`psetsFor:${ifcVersion}:${entityName}`, () =>
                getPropertySetsForEntityAsync(entityName, ifcVersion),
              ),
            )).then((lists) => lists.flat())
          : cachedLoad(`allPsets:${ifcVersion}`, () => getAllPropertySets(ifcVersion))
        // Warm the property data type cache once per ifcVersion (any property name).
        const warmPromise = cachedLoad(`dataTypeWarm:${ifcVersion}`, () =>
          getExpectedDataTypesForPropertyAsync('Reference', ifcVersion),
        )
        const [dataTypes, psets] = await Promise.all([dataTypesPromise, psetsPromise, warmPromise])
        if (cancelled) return

        setAllDataTypes(dataTypes)

        // Deduplicate property sets by name (keep first occurrence).
        const unique = psets.filter(
          (pset, index, self) => index === self.findIndex((p) => p.name === pset.name),
        )

        const customPsets = getCustomPropertySets()
        const ifcOptions: SearchableSelectOption[] = unique.map((pset) => ({
          value: pset.name,
          label: pset.name,
          description: `${pset.properties?.length || 0} properties`,
          category: 'IFC Property Sets',
        }))
        const customOptions: SearchableSelectOption[] = customPsets
          .filter((customPset) => !unique.some((ifcPset) => ifcPset.name === customPset.name))
          .map((pset) => ({
            value: pset.name,
            label: pset.name,
            description: `${pset.properties.length} custom properties`,
            category: 'Custom Property Sets',
          }))

        setPropertySetOptions([...ifcOptions, ...customOptions])
        setLoadedPropertySets([
          ...unique,
          ...customPsets.filter((customPset) => !unique.some((ifcPset) => ifcPset.name === customPset.name)),
        ])
      } catch (error) {
        console.warn('Failed to load property sets from schema:', error)
        if (!cancelled) {
          setPropertySetOptions([])
          setAllDataTypes([])
        }
      } finally {
        if (!cancelled) setLoading(false)
      }
    }
    run()
    return () => {
      cancelled = true
    }
  }, [entityKey, ifcVersion])

  // Get properties for the selected property set
  const properties = React.useMemo(() => {
    if (!data.propertySet) return []

    // Check if it's a custom property set
    if (isCustomPropertySet(data.propertySet)) {
      return getCustomProperties(data.propertySet)
    }

    // Try loaded property sets first
    const loadedPset = loadedPropertySets.find(ps => ps.name === data.propertySet)
    if (loadedPset && loadedPset.properties) {
      // Extract property names from loaded property set
      return loadedPset.properties.map((p: any) => p.name || p)
    }

    // Fallback to legacy function
    return getPropertiesForPropertySet(data.propertySet)
  }, [data.propertySet, loadedPropertySets])

  const handleBaseNameChange = (newBaseName: string) => {
    // Update the base name
    onChange("baseName", newBaseName)

    // Auto-select the correct data type for predefined properties
    const expectedTypes = getExpectedDataTypesForProperty(newBaseName)
    if (expectedTypes && expectedTypes.length > 0) {
      // Set to the first expected type (most common/recommended)
      onChange("dataType", expectedTypes[0])
    }
  }

  return (
    <>
      <FieldIssueWrap field="propertySet">
      <div className="space-y-2">
        <Label htmlFor="propertySet" className="text-sidebar-foreground">
          Property Set
          {loading && <span className="ml-2 text-xs text-muted-foreground">(Loading...)</span>}
          {entityLabel && (
            <span className="ml-2 text-xs text-muted-foreground">
              (Filtered for {entityLabel})
            </span>
          )}
        </Label>
        <SearchableSelect
          options={propertySetOptions}
          value={data.propertySet}
          onValueChange={(value) => {
            onChange("propertySet", value)
            onChange("baseName", "") // Reset property when changing set
          }}
          placeholder="Search property sets..."
          searchPlaceholder={entityLabel ? `Search property sets for ${entityLabel}...` : "Search property sets..."}
          emptyText="No property sets found"
          showCategories={true}
          maxHeight={300}
          disabled={loading}
          allowCustom={true}
          onCreateOption={(name) => {
            // Use the exact name provided by the user - no prefixing!
            // Pset_ prefix is RESERVED for standardized IFC property sets only
            addCustomPropertySet(name)
            onChange("propertySet", name)
            onChange("baseName", "") // Reset property

            // Reload options to include the new custom pset
            const customPsets = getCustomPropertySets()
            const newCustomOptions: SearchableSelectOption[] = customPsets.map(pset => ({
              value: pset.name,
              label: pset.name,
              description: `${pset.properties.length} custom properties`,
              category: 'Custom Property Sets'
            }))

            // Update options with new custom pset, avoiding duplicates
            setPropertySetOptions(prev => {
              const withoutOldCustom = prev.filter(opt => opt.category !== 'Custom Property Sets')
              const uniqueCustomOptions = newCustomOptions.filter(opt =>
                !withoutOldCustom.some(existing => existing.value === opt.value)
              )
              return [...withoutOldCustom, ...uniqueCustomOptions]
            })

            // Update loaded property sets, avoiding duplicates
            setLoadedPropertySets(prev => {
              const withoutOldCustom = prev.filter(pset => !isCustomPropertySet(pset.name))
              const uniqueCustomPsets = customPsets.filter(pset =>
                !withoutOldCustom.some(existing => existing.name === pset.name)
              )
              return [...withoutOldCustom, ...uniqueCustomPsets]
            })
          }}
        />
      </div>
      </FieldIssueWrap>
      <FieldIssueWrap field="baseName">
      <div className="space-y-2">
        <Label htmlFor="baseName" className="text-sidebar-foreground">
          Base Name
          {data.propertySet && (
            <span className="ml-2 text-xs text-muted-foreground">
              ({properties.length} properties available)
            </span>
          )}
        </Label>
        <SearchableSelect
          options={properties.map((prop: string) => {
            const expectedTypes = getExpectedDataTypesForProperty(prop)
            const isCustom = isCustomPropertySet(data.propertySet || '') && getCustomProperties(data.propertySet || '').includes(prop)
            return {
              value: prop,
              label: prop,
              description: expectedTypes ? `Recommended: ${expectedTypes.join(' or ')}` : (isCustom ? 'Custom Property' : 'Property'),
              category: isCustom ? 'Custom Properties' : (expectedTypes ? 'Recommended Type' : 'All Properties')
            }
          })}
          value={data.baseName || ""}
          onValueChange={handleBaseNameChange}
          placeholder="Search properties..."
          searchPlaceholder={`Search ${properties.length} properties...`}
          emptyText="No properties found"
          showCategories={true}
          maxHeight={300}
          allowCustom={true}
          onCreateOption={(name) => {
            if (data.propertySet) {
              addCustomProperty(data.propertySet, name)
              onChange("baseName", name)

              // Update properties list to include new custom property
              const updatedProperties = getCustomProperties(data.propertySet)

              // Update loaded property sets to reflect the change
              setLoadedPropertySets(prev => prev.map(pset => {
                if (pset.name === data.propertySet) {
                  return { ...pset, properties: updatedProperties }
                }
                return pset
              }))
            }
          }}
        />
      </div>
      </FieldIssueWrap>
      <FieldIssueWrap field="dataType">
      <div className="space-y-2">
        <Label htmlFor="dataType" className="text-sidebar-foreground">
          Data Type
          {data.baseName && getExpectedDataTypesForProperty(data.baseName) && (
            <span className="ml-2 text-xs text-muted-foreground">
              (Recommended: {getExpectedDataTypesForProperty(data.baseName)?.join(' or ')})
            </span>
          )}
        </Label>
        <SearchableSelect
          options={allDataTypes.map((dt) => {
            const expectedTypes = data.baseName ? getExpectedDataTypesForProperty(data.baseName) : null
            const isRecommended = expectedTypes?.includes(dt.name)

            return {
              value: dt.name,
              label: dt.name,
              description: dt.description,
              category: isRecommended ? 'Recommended' : 'All Types'
            }
          })}
          value={data.dataType || ""}
          onValueChange={(value) => onChange("dataType", value === "" ? undefined : value)}
          placeholder="Search data types... (optional)"
          searchPlaceholder="Search 60+ data types..."
          emptyText="No data types found"
          showCategories={true}
          maxHeight={300}
        />
      </div>
      </FieldIssueWrap>
      <div className="space-y-2">
        <Label htmlFor="value" className="text-sidebar-foreground">
          Value (Optional)
        </Label>
        <Input
          id="value"
          value={data.value || ""}
          onChange={(e) => onChange("value", e.target.value)}
          placeholder={getPlaceholderForDataType(data.dataType) || "Any value, or leave empty to match any"}
          className="bg-input border-border text-foreground"
        />
        <p className="text-[11px] text-muted-foreground">
          Leave empty to match any value. For multiple allowed values, type <code className="font-mono">[a, b, c]</code>, convertible to a Restriction node below.
        </p>
        {onConvertValueToRestriction && (
          <ConvertToRestrictionHint
            value={data.value || ""}
            onConvert={(values) => onConvertValueToRestriction(node.id, "value", values)}
          />
        )}
        {data.value && !parseBracketedValueList(data.value || "") && (
          <p className="text-xs text-muted-foreground">This property will be used as an applicability condition</p>
        )}
      </div>
      {inRequirements && (
        <CardinalitySelector
          value={data.cardinality}
          onChange={(value) => onChange("cardinality", value)}
        />
      )}
      <CollapsibleSection title="Advanced Options">
        <div className="space-y-2">
          <Label htmlFor="property-uri" className="text-sidebar-foreground text-xs">
            URI
          </Label>
          <Input
            id="property-uri"
            value={data.uri || ""}
            onChange={(e) => onChange("uri", e.target.value)}
            placeholder="https://example.com/property"
            className="bg-input border-border text-foreground"
          />
        </div>
        {inRequirements && (
          <div className="space-y-2">
            <Label htmlFor="property-instructions" className="text-sidebar-foreground text-xs">
              Instructions
            </Label>
            <Input
              id="property-instructions"
              value={data.instructions || ""}
              onChange={(e) => onChange("instructions", e.target.value)}
              placeholder="Instructions for IFC authors..."
              className="bg-input border-border text-foreground"
            />
          </div>
        )}
      </CollapsibleSection>
    </>
  )
}

function getPlaceholderForDataType(dataType?: string): string | undefined {
  if (!dataType) {
    return undefined
  }
  switch (dataType) {
    case "IFCBOOLEAN":
      return "true or false"
    case "IFCINTEGER":
      return "e.g., 120"
    case "IFCREAL":
      return "e.g., 3.14"
    case "IFCLABEL":
      return "e.g., REI120"
    case "IFCTEXT":
      return "Enter text..."
    default:
      return undefined
  }
}

function AttributeFields({ node, onChange, ifcVersion, nodes, edges, onConvertValueToRestriction }: { node: Node<any>; onChange: (field: string, value: any) => void; ifcVersion: IFCVersion; nodes: GraphNode[]; edges: GraphEdge[]; onConvertValueToRestriction?: (facetNodeId: string, fieldName: string, values: string[]) => void }) {
  const data = node.data as any // Type assertion for now
  const inRequirements = isInRequirementsSection(node.id, edges)

  // Get entity context from graph connections
  const entityContext = React.useMemo(() => {
    return getEntityContext(node.id, nodes, edges)
  }, [node.id, nodes, edges])
  const entityLabel = formatEntityNames(entityContext.entityNames)
  const entityKey = entityContext.entityNames.join(",")

  // Load attributes based on entity context
  const [attributeOptions, setAttributeOptions] = useState<SearchableSelectOption[]>([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let cancelled = false
    const commonAttributes = [
      { name: "Name", type: "IFCLABEL", optional: false },
      { name: "Description", type: "IFCTEXT", optional: true },
      { name: "Tag", type: "IFCLABEL", optional: true },
      { name: "GlobalId", type: "IFCGLOBALLYUNIQUEID", optional: false },
      { name: "ObjectType", type: "IFCLABEL", optional: true },
      { name: "OwnerHistory", type: "IFCOWNERHISTORY", optional: false },
    ]
    const toOptions = (attrs: Array<{ name: string; type: string; optional: boolean }>) =>
      attrs.map((attr) => ({
        value: attr.name,
        label: attr.name,
        description: `${attr.type}${attr.optional ? ' (optional)' : ''}`,
        category: attr.optional ? 'Optional' : 'Required',
      }))

    if (!entityKey) {
      setAttributeOptions(toOptions(commonAttributes))
      setLoading(false)
      return
    }

    Promise.all(entityKey.split(",").map((entityName) =>
      cachedLoad(`attributesFor:${ifcVersion}:${entityName}`, () =>
        getAttributesForEntity(entityName, ifcVersion),
      ),
    ))
      .then((lists) => {
        const byName = new Map(lists.flat().map((attr) => [attr.name, attr]))
        if (!cancelled) setAttributeOptions(toOptions([...byName.values()]))
      })
      .catch((error) => {
        console.warn('Failed to load attributes:', error)
        if (!cancelled) setAttributeOptions([])
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [entityKey, ifcVersion])

  return (
    <>
      <div className="space-y-2">
        <Label htmlFor="attribute-name" className="text-sidebar-foreground">
          Attribute Name
          {loading && <span className="ml-2 text-xs text-muted-foreground">(Loading...)</span>}
          {entityLabel && (
            <span className="ml-2 text-xs text-muted-foreground">
              (Filtered for {entityLabel})
            </span>
          )}
        </Label>
        {attributeOptions.length > 0 ? (
          <SearchableSelect
            options={attributeOptions}
            value={data.name || ""}
            onValueChange={(value) => onChange("name", value)}
            placeholder="Search attributes..."
            searchPlaceholder={entityLabel ? `Search attributes for ${entityLabel}...` : "Search attributes..."}
            emptyText="No attributes found"
            showCategories={true}
            maxHeight={300}
            disabled={loading}
          />
        ) : (
          <Input
            id="attribute-name"
            value={data.name || ""}
            onChange={(e) => onChange("name", e.target.value)}
            placeholder="e.g., Tag"
            className="bg-input border-border text-foreground font-mono"
          />
        )}
      </div>
      <div className="space-y-2">
        <Label htmlFor="attribute-value" className="text-sidebar-foreground">
          Value (Optional)
        </Label>
        <Input
          id="attribute-value"
          value={data.value || ""}
          onChange={(e) => onChange("value", e.target.value)}
          placeholder="Any value, or e.g. Fire Door / [Fire Door, Exit Door]"
          className="bg-input border-border text-foreground"
        />
        <p className="text-[11px] text-muted-foreground">
          Leave empty to match any value. Need several allowed values? Type them as <code className="font-mono">[a, b, c]</code>.
        </p>
        {onConvertValueToRestriction && (
          <ConvertToRestrictionHint
            value={data.value || ""}
            onConvert={(values) => onConvertValueToRestriction(node.id, "value", values)}
          />
        )}
      </div>
      {inRequirements && (
        <CardinalitySelector
          value={data.cardinality}
          onChange={(value) => onChange("cardinality", value)}
        />
      )}
      <CollapsibleSection title="Advanced Options">
        {inRequirements && (
          <div className="space-y-2">
            <Label htmlFor="attribute-instructions" className="text-sidebar-foreground text-xs">
              Instructions
            </Label>
            <Input
              id="attribute-instructions"
              value={data.instructions || ""}
              onChange={(e) => onChange("instructions", e.target.value)}
              placeholder="Instructions for IFC authors..."
              className="bg-input border-border text-foreground"
            />
          </div>
        )}
      </CollapsibleSection>
    </>
  )
}

function ClassificationFields({ node, onChange, ifcVersion, nodes, edges, onConvertValueToRestriction }: { node: Node<any>; onChange: (field: string, value: any) => void; ifcVersion: IFCVersion; nodes: GraphNode[]; edges: GraphEdge[]; onConvertValueToRestriction?: (facetNodeId: string, fieldName: string, values: string[]) => void }) {
  const data = node.data as any // Type assertion for now
  const inRequirements = isInRequirementsSection(node.id, edges)
  const [lookupOpen, setLookupOpen] = useState(false)
  const restricted = edges.some((e) => e.source === node.id && nodes.some((n) => n.id === e.target && n.type === "restriction"))

  return (
    <>
      <div className="space-y-2">
        <Label htmlFor="classification-system" className="text-sidebar-foreground">
          Classification System <span className="text-muted-foreground font-normal">(Optional)</span>
        </Label>
        <Input
          id="classification-system"
          value={data.system || ""}
          onChange={(e) => onChange("system", e.target.value)}
          placeholder="Any system, or e.g. Uniclass 2015, OmniClass, ETIM"
          className="bg-input border-border text-foreground font-mono"
        />
        <p className="text-[11px] text-muted-foreground">
          Leave empty to match any classification (any system). Type any string, the IDS schema doesn&apos;t constrain the system name.
        </p>
      </div>
      <div className="space-y-2">
        <Label htmlFor="classification-value" className="text-sidebar-foreground">
          Classification Code (Optional)
        </Label>
        <Input
          id="classification-value"
          value={data.value || ""}
          onChange={(e) => onChange("value", e.target.value)}
          placeholder="Any code, or e.g. Pr_20_70_05_05 / [Pr_20_70_05_05, Pr_20_70_05_06]"
          className="bg-input border-border text-foreground font-mono"
        />
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => setLookupOpen(true)}
          disabled={restricted}
          title={restricted ? "The attached restriction decides the code" : undefined}
        >
          <Search className="h-4 w-4 mr-1" />
          Find in bSDD
        </Button>
        <BsddLookupDialog
          key={node.id}
          open={lookupOpen}
          onOpenChange={setLookupOpen}
          system={data.system || ""}
          onSelect={(found) => {
            if (data.fieldRestrictions) onChange("fieldRestrictions", undefined)
            onChange("system", found.dictionaryName)
            onChange("value", found.code)
            onChange("uri", found.uri)
          }}
        />
        <p className="text-[11px] text-muted-foreground">
          Leave empty to match any code under this system. Multiple acceptable codes? Use <code className="font-mono">[a, b, c]</code>.
        </p>
        {onConvertValueToRestriction && (
          <ConvertToRestrictionHint
            value={data.value || ""}
            onConvert={(values) => onConvertValueToRestriction(node.id, "value", values)}
          />
        )}
      </div>
      {inRequirements && (
        <CardinalitySelector
          value={data.cardinality}
          onChange={(value) => onChange("cardinality", value)}
        />
      )}
      <CollapsibleSection title="Advanced Options">
        <div className="space-y-2">
          <Label htmlFor="classification-uri" className="text-sidebar-foreground text-xs">
            URI
          </Label>
          <Input
            id="classification-uri"
            value={data.uri || ""}
            onChange={(e) => onChange("uri", e.target.value)}
            placeholder="https://example.com/classification"
            className="bg-input border-border text-foreground"
          />
        </div>
        {inRequirements && (
          <div className="space-y-2">
            <Label htmlFor="classification-instructions" className="text-sidebar-foreground text-xs">
              Instructions
            </Label>
            <Input
              id="classification-instructions"
              value={data.instructions || ""}
              onChange={(e) => onChange("instructions", e.target.value)}
              placeholder="Instructions for IFC authors..."
              className="bg-input border-border text-foreground"
            />
          </div>
        )}
      </CollapsibleSection>
    </>
  )
}

function MaterialFields({ node, onChange, ifcVersion, nodes, edges, onConvertValueToRestriction }: { node: Node<any>; onChange: (field: string, value: any) => void; ifcVersion: IFCVersion; nodes: GraphNode[]; edges: GraphEdge[]; onConvertValueToRestriction?: (facetNodeId: string, fieldName: string, values: string[]) => void }) {
  const data = node.data as any // Type assertion for now
  const inRequirements = isInRequirementsSection(node.id, edges)

  return (
    <>
      <div className="space-y-2">
        <Label htmlFor="material-value" className="text-sidebar-foreground">
          Material Value <span className="text-muted-foreground font-normal">(Optional)</span>
        </Label>
        <Input
          id="material-value"
          value={data.value || ""}
          onChange={(e) => onChange("value", e.target.value)}
          placeholder="Any material, or e.g. concrete, oak, rebar steel"
          className="bg-input border-border text-foreground font-mono"
        />
        <p className="text-[11px] text-muted-foreground">
          Leave empty to match any material. Multiple acceptable values? Use <code className="font-mono">[a, b, c]</code>.
        </p>
        {onConvertValueToRestriction && (
          <ConvertToRestrictionHint
            value={data.value || ""}
            onConvert={(values) => onConvertValueToRestriction(node.id, "value", values)}
          />
        )}
      </div>
      {inRequirements && (
        <CardinalitySelector
          value={data.cardinality}
          onChange={(value) => onChange("cardinality", value)}
        />
      )}
      <CollapsibleSection title="Advanced Options">
        <div className="space-y-2">
          <Label htmlFor="material-uri" className="text-sidebar-foreground text-xs">
            URI
          </Label>
          <Input
            id="material-uri"
            value={data.uri || ""}
            onChange={(e) => onChange("uri", e.target.value)}
            placeholder="https://example.com/material"
            className="bg-input border-border text-foreground"
          />
        </div>
        {inRequirements && (
          <div className="space-y-2">
            <Label htmlFor="material-instructions" className="text-sidebar-foreground text-xs">
              Instructions
            </Label>
            <Input
              id="material-instructions"
              value={data.instructions || ""}
              onChange={(e) => onChange("instructions", e.target.value)}
              placeholder="Instructions for IFC authors..."
              className="bg-input border-border text-foreground"
            />
          </div>
        )}
      </CollapsibleSection>
    </>
  )
}

function PartOfFields({ node, onChange, ifcVersion, nodes, edges }: { node: Node<any>; onChange: (field: string, value: any) => void; ifcVersion: IFCVersion; nodes: GraphNode[]; edges: GraphEdge[] }) {
  const data = node.data as any // Type assertion for now
  const inRequirements = isInRequirementsSection(node.id, edges)

  // Load all entities dynamically (like EntityFields does)
  const [allEntities, setAllEntities] = useState<SearchableSelectOption[]>([])
  const [entitiesLoading, setEntitiesLoading] = useState(true)

  useEffect(() => {
    let cancelled = false
    cachedLoad(`entities:${ifcVersion}`, () => getAllEntities(ifcVersion))
      .then((entities) => {
        if (cancelled) return
        const entityOptions: SearchableSelectOption[] = entities.map((entity) => ({
          value: entity.name,
          label: entity.name,
          description: entity.description,
          category: entity.category,
        }))
        setAllEntities(entityOptions)
      })
      .catch((error) => {
        console.warn('Failed to load entities from schema:', error)
        if (!cancelled) setAllEntities([])
      })
      .finally(() => {
        if (!cancelled) setEntitiesLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [ifcVersion])

  // Load spatial relations - always show all 6 valid IDS relations
  // PartOf relations are NOT filtered by applicability entity - all relations are valid
  const [relationOptions, setRelationOptions] = useState<SearchableSelectOption[]>([])
  const [relationsLoading, setRelationsLoading] = useState(true)

  useEffect(() => {
    const loadSpatialRelations = async () => {
      try {
        // Always return all valid IDS PartOf relations regardless of entity context
        const allRelations = [
          "IFCRELAGGREGATES",
          "IFCRELASSIGNSTOGROUP",
          "IFCRELCONTAINEDINSPATIALSTRUCTURE",
          "IFCRELNESTS",
          "IFCRELVOIDSELEMENT",
          "IFCRELFILLSELEMENT"
        ]
        const relationOptions: SearchableSelectOption[] = allRelations.map(relation => ({
          value: relation,
          label: relation,
          description: 'Valid IDS PartOf relation',
          category: 'All Relations'
        }))
        setRelationOptions(relationOptions)
      } catch (error) {
        console.warn('Failed to load spatial relations:', error)
        setRelationOptions([])
      } finally {
        setRelationsLoading(false)
      }
    }

    loadSpatialRelations()
  }, [ifcVersion])

  return (
    <>
      <div className="space-y-2">
        <Label htmlFor="partof-entity" className="text-sidebar-foreground">
          Entity Type
          {entitiesLoading && <span className="ml-2 text-xs text-muted-foreground">(Loading...)</span>}
        </Label>
        <SearchableSelect
          options={allEntities}
          value={data.entity || ""}
          onValueChange={(value) => onChange("entity", value)}
          placeholder="Search entities..."
          searchPlaceholder="Search 876+ entities..."
          emptyText="No entities found"
          showCategories={true}
          maxHeight={400}
          disabled={entitiesLoading}
        />
      </div>
      <div className="space-y-2">
        <Label htmlFor="partof-relation" className="text-sidebar-foreground">
          Relation Type (Optional)
          {relationsLoading && <span className="ml-2 text-xs text-muted-foreground">(Loading...)</span>}
        </Label>
        {relationOptions.length > 0 ? (
          <SearchableSelect
            options={relationOptions}
            value={data.relation || ""}
            onValueChange={(value) => onChange("relation", value)}
            placeholder="Search relations..."
            searchPlaceholder="Search relations..."
            emptyText="No relations found"
            showCategories={true}
            maxHeight={300}
            disabled={relationsLoading}
          />
        ) : (
          <Select
            value={data.relation || ""}
            onValueChange={(value) => onChange("relation", value)}
          >
            <SelectTrigger className="bg-input border-border text-foreground font-mono">
              <SelectValue placeholder="Select relation" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="IFCRELAGGREGATES">IFCRELAGGREGATES</SelectItem>
              <SelectItem value="IFCRELASSIGNSTOGROUP">IFCRELASSIGNSTOGROUP</SelectItem>
              <SelectItem value="IFCRELCONTAINEDINSPATIALSTRUCTURE">IFCRELCONTAINEDINSPATIALSTRUCTURE</SelectItem>
              <SelectItem value="IFCRELNESTS">IFCRELNESTS</SelectItem>
              <SelectItem value="IFCRELVOIDSELEMENT">IFCRELVOIDSELEMENT</SelectItem>
              <SelectItem value="IFCRELFILLSELEMENT">IFCRELFILLSELEMENT</SelectItem>
            </SelectContent>
          </Select>
        )}
      </div>
      {inRequirements && (
        <CardinalitySelector
          value={data.cardinality}
          onChange={(value) => onChange("cardinality", value)}
        />
      )}
      <CollapsibleSection title="Advanced Options">
        {inRequirements && (
          <div className="space-y-2">
            <Label htmlFor="partof-instructions" className="text-sidebar-foreground text-xs">
              Instructions
            </Label>
            <Input
              id="partof-instructions"
              value={data.instructions || ""}
              onChange={(e) => onChange("instructions", e.target.value)}
              placeholder="Instructions for IFC authors..."
              className="bg-input border-border text-foreground"
            />
          </div>
        )}
      </CollapsibleSection>
    </>
  )
}

function RestrictionFields({ node, onChange, ifcVersion }: { node: Node<any>; onChange: (field: string, value: any) => void; ifcVersion: IFCVersion }) {
  const data = node.data as any // Type assertion for now
  const [enumerationMode, setEnumerationMode] = useState<"chips" | "list">("chips")
  const [showImportDialog, setShowImportDialog] = useState(false)
  const [showBulkModal, setShowBulkModal] = useState(false)

  return (
    <>
      <div className="space-y-2">
        <Label htmlFor="restriction-type" className="text-sidebar-foreground">
          Restriction Type
        </Label>
        <Select
          value={data.restrictionType || ""}
          onValueChange={(value) => onChange("restrictionType", value)}
        >
          <SelectTrigger className="bg-input border-border text-foreground font-mono">
            <SelectValue placeholder="Select restriction type" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="enumeration">Enumeration</SelectItem>
            <SelectItem value="pattern">Pattern</SelectItem>
            <SelectItem value="bounds">Bounds</SelectItem>
            <SelectItem value="length">Length</SelectItem>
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
          <Label htmlFor="restriction-pattern" className="text-sidebar-foreground">
            Pattern (Regex)
          </Label>
          <Input
            id="restriction-pattern"
            value={data.pattern || ""}
            onChange={(e) => onChange("pattern", e.target.value)}
            placeholder="^[A-Z][0-9]+$"
            className="bg-input border-border text-foreground font-mono"
          />
        </div>
      )}

      {data.restrictionType === "bounds" && (
        <div className="grid grid-cols-2 gap-2">
          <div className="space-y-2">
            <Label htmlFor="restriction-min" className="text-sidebar-foreground">
              Min Value
            </Label>
            <Input
              id="restriction-min"
              value={data.minValue || ""}
              onChange={(e) => onChange("minValue", e.target.value)}
              placeholder="0"
              className="bg-input border-border text-foreground"
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="restriction-max" className="text-sidebar-foreground">
              Max Value
            </Label>
            <Input
              id="restriction-max"
              value={data.maxValue || ""}
              onChange={(e) => onChange("maxValue", e.target.value)}
              placeholder="100"
              className="bg-input border-border text-foreground"
            />
          </div>
        </div>
      )}

      {data.restrictionType === "length" && (
        <div className="grid grid-cols-2 gap-2">
          <div className="space-y-2">
            <Label htmlFor="restriction-min-length" className="text-sidebar-foreground">
              Min Length
            </Label>
            <Input
              id="restriction-min-length"
              value={data.minLength || ""}
              onChange={(e) => onChange("minLength", e.target.value)}
              placeholder="1"
              className="bg-input border-border text-foreground"
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="restriction-max-length" className="text-sidebar-foreground">
              Max Length
            </Label>
            <Input
              id="restriction-max-length"
              value={data.maxLength || ""}
              onChange={(e) => onChange("maxLength", e.target.value)}
              placeholder="255"
              className="bg-input border-border text-foreground"
            />
          </div>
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

function ValidationBadge({
  validationState,
  onValidateNow,
  isValidating,
  isDisabled
}: {
  validationState: ValidationState
  onValidateNow?: () => void
  isValidating: boolean
  isDisabled: boolean
}) {
  const getStatusIcon = () => {
    if (isValidating) {
      return <Loader2 className="h-3.5 w-3.5 animate-spin text-blue-500" />
    }

    if (validationState.status === 'error') {
      return <XCircle className="h-3.5 w-3.5 text-red-500" />
    }

    if (validationState.result?.status === 0) {
      return <CheckCircle2 className="h-3.5 w-3.5 text-green-500" />
    }

    if (validationState.result?.status && validationState.result.status !== 0) {
      return <AlertCircle className="h-3.5 w-3.5 text-yellow-500" />
    }

    return <AlertCircle className="h-3.5 w-3.5 text-gray-400" />
  }

  const getStatusColor = () => {
    if (isValidating) return "border-blue-500/50 bg-blue-500/10"
    if (validationState.status === 'error') return "border-red-500/50 bg-red-500/10"
    if (validationState.result?.status === 0) return "border-green-500/50 bg-green-500/10"
    if (validationState.result?.status && validationState.result.status !== 0) return "border-yellow-500/50 bg-yellow-500/10"
    return "border-gray-400/50 bg-gray-400/10"
  }

  return (
    <div className="flex items-center gap-1.5">
      <div className={`flex items-center gap-1.5 px-2 py-1 rounded-md border ${getStatusColor()}`}>
        {getStatusIcon()}
        <span className="text-xs font-medium text-sidebar-foreground">IDS</span>
      </div>
      {onValidateNow && (
        <Button
          variant="ghost"
          size="sm"
          onClick={onValidateNow}
          disabled={isDisabled || isValidating}
          className="h-7 w-7 p-0"
          title="Validate IDS"
        >
          {isValidating ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <RefreshCw className="h-3.5 w-3.5" />
          )}
        </Button>
      )}
    </div>
  )
}

/**
 * Renders the inspector's validation issue list, partitioned into the selected
 * node's own problems ("On this node") and everything else ("Elsewhere"). Rows
 * for other nodes are clickable and call {@link onIssueSelect} to jump to them.
 *
 * @param issues - All client-side validation issues for the current graph.
 * @param selectedNodeId - The currently selected node, used to partition rows.
 * @param onIssueSelect - Invoked with a row's `(nodeId, field)` to navigate to it.
 */
function ValidationIssues({
  issues,
  selectedNodeId,
  onIssueSelect,
}: {
  issues: ValidationIssue[]
  selectedNodeId?: string
  onIssueSelect?: (nodeId: string, field?: string) => void
}) {
  // The selected node's *field* issues are already shown inline at their
  // controls (see FieldIssueWrap), so listing them here too would repeat the
  // same message two or three times. Surface only this node's node-level issues
  // (no specific field) plus a clickable group for problems on other nodes.
  const onThisNode = issues.filter(
    (i) => i.nodeId === selectedNodeId && !i.field,
  )
  const elsewhere = issues.filter((i) => !i.nodeId || i.nodeId !== selectedNodeId)

  const renderRow = (issue: ValidationIssue, key: string, linkable: boolean) => {
    const isError = issue.severity === 'error'
    const tone = isError
      ? 'bg-red-500/[0.06] ring-red-500/25'
      : 'bg-amber-500/[0.06] ring-amber-500/25'
    const content = (
      <div className="flex items-start gap-2">
        {/* Severity rail — accent, not a flood of colour */}
        <span
          aria-hidden
          className={cn(
            'mt-0.5 w-0.5 self-stretch rounded-full',
            isError ? 'bg-red-500/70' : 'bg-amber-500/70',
          )}
        />
        {isError ? (
          <XCircle className="mt-px h-3.5 w-3.5 flex-shrink-0 text-red-500" />
        ) : (
          <AlertCircle className="mt-px h-3.5 w-3.5 flex-shrink-0 text-amber-500" />
        )}
        <span className="flex-1 leading-snug text-foreground/90">{issue.message}</span>
        {linkable && (
          <Locate className="mt-px h-3.5 w-3.5 flex-shrink-0 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100" />
        )}
      </div>
    )
    if (linkable && onIssueSelect) {
      return (
        <button
          key={key}
          type="button"
          onClick={() => onIssueSelect(issue.nodeId!, issue.field)}
          title="Go to node"
          aria-label={`Go to node: ${issue.message}`}
          className={cn(
            'group block w-full rounded-lg px-2.5 py-2 text-left text-xs ring-1 ring-inset transition-colors hover:bg-foreground/[0.04]',
            tone,
          )}
        >
          {content}
        </button>
      )
    }
    return (
      <div key={key} className={cn('rounded-lg px-2.5 py-2 text-xs ring-1 ring-inset', tone)}>
        {content}
      </div>
    )
  }

  if (onThisNode.length === 0 && elsewhere.length === 0) return null

  return (
    <div className="space-y-2.5">
      {onThisNode.length > 0 && (
        <div className="space-y-1.5">
          <p className="text-[10px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">
            On this node
          </p>
          {onThisNode.map((issue, i) => renderRow(issue, `this-${i}`, false))}
        </div>
      )}
      {elsewhere.length > 0 && (
        <div className="space-y-1.5">
          <p className="text-[10px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">
            {elsewhere.length} issue{elsewhere.length === 1 ? '' : 's'} elsewhere
          </p>
          {elsewhere.map((issue, i) => renderRow(issue, `else-${i}`, Boolean(issue.nodeId)))}
        </div>
      )}
    </div>
  )
}
