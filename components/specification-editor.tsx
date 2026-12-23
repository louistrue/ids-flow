"use client"

import { useState, useCallback, useEffect, useMemo, useRef } from "react"
import { ReactFlowProvider } from "@xyflow/react"
import { Group, Panel } from "react-resizable-panels"
import { CustomPanelResizeHandle } from "@/components/ui/panel-resize-handle"
import { NodePalette } from "./node-palette"
import { InspectorPanel } from "./inspector-panel"
import { SchemaSwitcher } from "./schema-switcher"
import { TemplatesDialog } from "./templates-dialog"
import { IdsExportDialog } from "./ids-export-dialog"
import { Button } from "./ui/button"
import { Copy, Download, FilePlus2, Upload, FileText, Layout, LayoutGrid, RotateCcw, RotateCw, HelpCircle, MoreVertical, Printer } from "lucide-react"
import { ThemeToggle } from "@/components/theme-toggle"
import Link from "next/link"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger, DropdownMenuSeparator } from "./ui/dropdown-menu"
import type { IFCVersion } from "@/lib/ifc-schema"
import { resolveTemplateEdges, type SpecTemplate } from "@/lib/templates"
import { GraphCanvas } from "./graph-canvas"
import type { GraphNode, GraphEdge, NodeData, IdsMetadata } from "@/lib/graph-types"
import { initialNodes, initialEdges } from "@/lib/initial-data"
import { loadProjectState, readMetadata, saveProjectState } from "@/lib/project-session-store"
import { convertGraphToIdsXml } from "@/lib/ids-xml-converter"
import { convertIdsXmlToGraph } from "@/lib/ids-xml-parser"
import { generateIdsReportHtml } from "@/lib/ids-report"
import { calculateSmartPositionForNewNode, findTemplateOffset, calculateNodePosition, DEFAULT_LAYOUT_CONFIG, relayoutNodes, findExistingNode, type ArrangeMode } from "@/lib/node-layout"
import { useIdsValidation } from "@/lib/use-ids-validation"
import { useUndoRedo } from "@/lib/use-undo-redo"
import { AppFooter } from "./app-footer"
import { AddSpecificationsDialog } from "./add-specifications-dialog"
import { BulkEditDialog } from "./bulk-edit-dialog"
import { EditorBreadcrumb } from "./editor-breadcrumb"
import { RevisionsDialog } from "./revisions-dialog"
import { saveRevision, type Revision } from "@/lib/revisions"
import { copyBelow, duplicateSpecifications, extractSpecifications, fingerprint, type EditorState, type GraphPart } from "@/lib/spec-graph"

const INITIAL_CONTENT = fingerprint({ nodes: initialNodes, edges: initialEdges, ifcVersion: "IFC4X3_ADD2" })

export function SpecificationEditor() {
  const normalizeIfcVersion = useCallback((value: unknown): IFCVersion | undefined => {
    if (typeof value !== "string") return undefined
    const supported: IFCVersion[] = ["IFC2X3", "IFC4", "IFC4X3_ADD2"]
    return supported.includes(value as IFCVersion) ? (value as IFCVersion) : undefined
  }, [])

  // IMPORTANT: do *not* read sessionStorage in these initialisers. The
  // editor is a `"use client"` component but Next.js still server-renders it
  // on the initial page load; sessionStorage is only available in the
  // browser, so anything we initialise from it here would differ between the
  // server-rendered HTML and the first client render and trigger a
  // hydration mismatch (the arrange-mode toggle button label / title / aria
  // are the most visible casualties). Instead, mount with the same defaults
  // the server uses and then rehydrate from sessionStorage in a single
  // effect below, guarded by `hydrated` so the autosave effect doesn't
  // overwrite the stored state with the empty defaults in the meantime.
  const [nodes, setNodes] = useState<GraphNode[]>(initialNodes)
  const [edges, setEdges] = useState<GraphEdge[]>(initialEdges)
  const [selectedNode, setSelectedNode] = useState<GraphNode | null>(null)
  // Pending selection request for newly created nodes. GraphCanvas picks this
  // up via prop, marks the IDs selected on React Flow's internal node state,
  // and then calls onPendingSelectionConsumed to clear it. This is how new
  // nodes (from palette click, template apply, paste, duplicate, restriction
  // conversion, IDS/JSON import) become the current selection without a
  // manual click.
  const [pendingSelectionIds, setPendingSelectionIds] = useState<string[] | null>(null)
  // Mount with the default IFC version and rehydrate from sessionStorage in
  // the post-mount effect below (see the `hydrated` note) so the server and
  // first client render stay identical and don't trigger a hydration mismatch.
  const [ifcVersion, setIfcVersion] = useState<IFCVersion>("IFC4X3_ADD2")
  // Canvas arrange mode. "grouped" keeps the original two-column layout
  // (facets left, spec right, specs stacked vertically). "stacked" arranges
  // each specification as its own vertical column (spec on top, facets
  // stacked beneath it, specs placed side-by-side). The mode is persisted in
  // sessionStorage alongside the rest of the project state.
  const [arrangeMode, setArrangeMode] = useState<ArrangeMode>("grouped")
  // Flips to true after the first client-side mount once we've had a chance
  // to read sessionStorage. Used to gate the autosave effect so the freshly
  // mounted defaults can't clobber a saved project on the way in.
  const [hydrated, setHydrated] = useState(false)
  // Pending viewport-focus request. When set, GraphCanvas animates the canvas
  // to center+zoom the node, then clears it via onPendingFocusConsumed. Used by
  // the "click a validation error → jump to its node" flow. Separate from
  // pendingSelectionIds because focus must run inside the ReactFlowProvider
  // (it needs useReactFlow), while selection is plain node state.
  const [pendingFocusNodeId, setPendingFocusNodeId] = useState<string | null>(null)
  // The field a validation error points at (e.g. 'dataType'), with a nonce so
  // clicking the same error twice re-triggers the inspector's flash/scroll.
  const [activeIssueField, setActiveIssueField] = useState<
    { nodeId: string; field?: string; nonce: number } | null
  >(null)
  const [jsonFileInputRef, setJsonFileInputRef] = useState<HTMLInputElement | null>(null)
  const [idsFileInputRef, setIdsFileInputRef] = useState<HTMLInputElement | null>(null)
  const [exportDialogOpen, setExportDialogOpen] = useState(false)
  // IDS-level <info> metadata captured from the last imported file, so the
  // human-readable report (#60) and re-export can show the real title / author
  // / date instead of falling back to the first spec's name.
  const [idsMetadata, setIdsMetadata] = useState<IdsMetadata | null>(null)
  // Fingerprint of the canvas when it was last opened from or exported to a file.
  const [savedContent, setSavedContent] = useState(INITIAL_CONTENT)
  const currentState: EditorState = useMemo(
    () => ({ nodes, edges, ifcVersion, idsMetadata }),
    [nodes, edges, ifcVersion, idsMetadata],
  )
  const content = useMemo(() => fingerprint(currentState), [currentState])
  const unsaved = content !== savedContent
  const [bulkEditOpen, setBulkEditOpen] = useState(false)
  const [revisionsOpen, setRevisionsOpen] = useState(false)
  // Specifications of another IDS file, waiting for the user to choose from them.
  const [incoming, setIncoming] = useState<{ fileName: string; graph: GraphPart } | null>(null)
  const addSpecificationsInputRef = useRef<HTMLInputElement>(null)
  // Whether an OS file is being dragged over the editor (#57). Tracked with a
  // depth counter because dragenter/dragleave also fire when crossing between
  // child elements, which would otherwise flicker the drop overlay.
  const [isFileDragOver, setIsFileDragOver] = useState(false)
  const dragDepthRef = useRef(0)

  // IDS Validation hook
  const {
    validationState,
    validateNow,
    isValidating,
    isDisabled: isValidationDisabled,
  } = useIdsValidation(nodes, edges, ifcVersion)

  // Undo/Redo hook
  const history = useMemo(() => ({ nodes, edges, idsMetadata, ifcVersion }), [nodes, edges, idsMetadata, ifcVersion])
  const restoreHistory = useCallback((state: typeof history) => {
    setNodes(state.nodes)
    setEdges(state.edges)
    setIdsMetadata(state.idsMetadata)
    setIfcVersion(state.ifcVersion)
  }, [])
  const { undo, redo, takeSnapshot, canUndo, canRedo } = useUndoRedo(history, restoreHistory)
  const changeIfcVersion = useCallback((version: IFCVersion) => {
    takeSnapshot()
    setIfcVersion(version)
  }, [takeSnapshot])

  // Keyboard shortcuts for undo/redo
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 'z') {
        e.preventDefault()
        if (e.shiftKey) redo()
        else undo()
      } else if ((e.ctrlKey || e.metaKey) && e.key === 'y') {
        e.preventDefault()
        redo()
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [undo, redo])

  // Rehydrate from sessionStorage exactly once after first client mount.
  // Doing this in an effect (rather than in the useState initialisers) keeps
  // the server-rendered HTML and the first client render identical, which is
  // what avoids the hydration mismatch on the arrange-mode toggle button and
  // anything else whose label/aria depends on the persisted state. After
  // applying the saved values we flip `hydrated` so the autosave effect can
  // start syncing further changes back to sessionStorage.
  useEffect(() => {
    const saved = loadProjectState()
    if (saved) {
      setNodes(saved.nodes)
      setEdges(saved.edges)
      const v = normalizeIfcVersion(saved.ifcVersion)
      if (v) setIfcVersion(v)
      if (saved.arrangeMode === "stacked" || saved.arrangeMode === "grouped") {
        setArrangeMode(saved.arrangeMode)
      }
      setIdsMetadata(saved.idsMetadata ?? null)
      if (saved.savedContent) setSavedContent(saved.savedContent)
    }
    setHydrated(true)
  }, [normalizeIfcVersion])

  // Persist project state to sessionStorage so it survives navigation (e.g.
  // to /docs and back). Gated on `hydrated` so the initial render with empty
  // defaults doesn't overwrite a saved project before we've had a chance to
  // read it back in the effect above.
  useEffect(() => {
    if (!hydrated) return
    saveProjectState(nodes, edges, ifcVersion, arrangeMode, idsMetadata, savedContent)
  }, [hydrated, nodes, edges, ifcVersion, arrangeMode, idsMetadata, savedContent])

  // The session ends with the tab, so ask before closing it with work that is in no file
  useEffect(() => {
    if (!unsaved) return
    const warn = (event: BeforeUnloadEvent) => event.preventDefault()
    window.addEventListener("beforeunload", warn)
    return () => window.removeEventListener("beforeunload", warn)
  }, [unsaved])

  /** Keep the current canvas as a revision before something replaces it. */
  const keepRevision = useCallback((reason: string, state: EditorState = currentState) => {
    if (fingerprint(state) !== INITIAL_CONTENT) saveRevision(state, reason)
  }, [currentState])

  const updateNodeData = useCallback((nodeId: string, data: any) => {
    takeSnapshot(`${nodeId}:${Object.keys(data).join()}`)
    setNodes((nds) => {
      return nds.map((node) => {
        if (node.id === nodeId) {
          const updatedNode = { ...node, data: { ...node.data, ...data } }
          // Update selectedNode if it's the same node so the inspector
          // reflects the new value without a manual re-click.
          if (selectedNode && selectedNode.id === nodeId) {
            setSelectedNode(updatedNode)
          }
          return updatedNode
        }
        return node
      })
    })
  }, [selectedNode, takeSnapshot])

  const addNode = useCallback((type: string, position: { x: number; y: number }) => {
    takeSnapshot() // Capture BEFORE adding node
    const smartPosition = calculateSmartPositionForNewNode(type, nodes, edges, position)

    const newNode: GraphNode = {
      id: `${type}-${Date.now()}`,
      type,
      position: smartPosition,
      data: getDefaultNodeData(type, ifcVersion) as NodeData,
    }
    setNodes((nds) => [...nds, newNode])
    setPendingSelectionIds([newNode.id])
  }, [nodes, edges, ifcVersion, takeSnapshot])

  const arrangeAll = useCallback(() => {
    takeSnapshot() // Capture BEFORE rearranging
    const updatedNodes = relayoutNodes(nodes, edges, arrangeMode)
    setNodes(updatedNodes)
  }, [nodes, edges, takeSnapshot, arrangeMode])

  // Flip between grouped/stacked layout and immediately re-arrange so the
  // user sees the result of the toggle without a second click on "Arrange
  // All". We snapshot first so the layout flip is itself undoable.
  const toggleArrangeMode = useCallback(() => {
    const nextMode: ArrangeMode = arrangeMode === "stacked" ? "grouped" : "stacked"
    takeSnapshot()
    setArrangeMode(nextMode)
    setNodes(relayoutNodes(nodes, edges, nextMode))
  }, [arrangeMode, nodes, edges, takeSnapshot])

  const applyTemplate = useCallback((template: SpecTemplate) => {
    const timestamp = Date.now()
    const templateEdges = resolveTemplateEdges(template)

    // Find a clear area for the new template (stack vertically)
    const offset = findTemplateOffset(nodes, { x: 600, y: 150 })

    // Track which nodes we're adding vs reusing
    const nodesToAdd: GraphNode[] = []
    const nodeIdMap = new Map<string, string>() // template index -> actual node id

    // First pass: check for existing nodes and create new ones
    template.nodes.forEach((node, index) => {
      if (node.type === 'spec') {
        // Always create new spec node
        const newNode: GraphNode = {
          ...node,
          id: `${node.type}-${timestamp}-${index}`,
          position: { x: offset.x, y: offset.y },
          type: node.type || 'spec',
          data: node.data as NodeData,
        }
        nodesToAdd.push(newNode)
        nodeIdMap.set(index.toString(), newNode.id)
      } else {
        // Check if we can reuse an existing node
        const existingNode = findExistingNode(nodes, node.type || 'spec', node.data)

        if (existingNode) {
          // Reuse existing node
          nodeIdMap.set(index.toString(), existingNode.id)
        } else {
          // Create new node
          // Determine if this node is on the applicability or requirements side
          let targetHandle: 'applicability' | 'requirements' = 'requirements'
          const specEdge = templateEdges.find(e => e.source === index && e.target === 0)
          if (specEdge?.targetHandle) targetHandle = specEdge.targetHandle

          console.log(`🔧 Creating new ${node.type} node (${targetHandle})`)

          // Find the spec node ID for this template
          const specNodeId = nodeIdMap.get('0') // First node is always the spec

          const position = calculateNodePosition(
            node.type || 'spec',
            targetHandle || 'requirements',
            [...nodes, ...nodesToAdd], // Include existing nodes AND nodes being added
            edges, // Pass current edges
            specNodeId || 'temp-spec', // Pass spec ID
            {
              ...DEFAULT_LAYOUT_CONFIG,
              specPosition: offset,
              baseX: offset.x - 500,
              baseY: offset.y - 50,
            }
          )

          const newNode: GraphNode = {
            ...node,
            id: `${node.type}-${timestamp}-${index}`,
            position,
            type: node.type || 'spec',
            data: node.data as NodeData,
          }
          nodesToAdd.push(newNode)
          nodeIdMap.set(index.toString(), newNode.id)

          console.log(`✅ Created node ${newNode.id} at:`, position)
        }
      }
    })

    // Create edges using the actual node IDs
    const newEdges: GraphEdge[] = templateEdges.map((edge, index) => {
      const sourceId = nodeIdMap.get(edge.source.toString())
      const targetId = nodeIdMap.get(edge.target.toString())

      if (!sourceId || !targetId) {
        console.warn('Missing node ID for edge:', { edge, sourceId, targetId })
        return null
      }

      return {
        id: `edge-${timestamp}-${index}`,
        source: sourceId,
        target: targetId,
        targetHandle: edge.targetHandle,
      }
    }).filter(Boolean) as GraphEdge[]

    // Add new nodes and edges
    takeSnapshot() // Capture BEFORE applying template
    setNodes((nds) => [...nds, ...nodesToAdd])
    setEdges((eds) => [...eds, ...newEdges])

    // Auto-select the new spec node so the inspector reflects what was just
    // dropped in. Templates always include a spec in nodesToAdd[0].
    const newSpec = nodesToAdd.find((n) => n.type === 'spec')
    if (newSpec) setPendingSelectionIds([newSpec.id])
  }, [nodes, edges, takeSnapshot])

  const cloneAsProfile = useCallback(() => {
    if (!selectedNode || selectedNode.type !== "spec") return

    const relatedNodes = nodes.filter((node) => {
      return edges.some((edge) => edge.target === selectedNode.id && edge.source === node.id)
    })

    const timestamp = Date.now()

    // Find a clear area for the new profile (stack vertically like templates)
    const offset = findTemplateOffset(nodes, { x: 600, y: 150 })

    const clonedSpec: GraphNode = {
      ...selectedNode,
      id: `spec-${timestamp}`,
      position: offset,
      data: {
        ...selectedNode.data,
        name: `${selectedNode.data.name}-Profile`,
        description: `Profile variant of ${selectedNode.data.name}`,
      },
    }

    // Track which nodes we're adding vs reusing
    const nodesToAdd: GraphNode[] = []
    const nodeIdMap = new Map<string, string>() // original node id -> cloned node id

    // First pass: check for existing nodes and create new ones
    relatedNodes.forEach((node, index) => {
      // Check if we can reuse an existing node
      const existingNode = findExistingNode(nodes, node.type, node.data)

      if (existingNode) {
        // Reuse existing node
        nodeIdMap.set(node.id, existingNode.id)
      } else {
        // Create new node with smart positioning
        const edge = edges.find(e => e.source === node.id && e.target === selectedNode.id)
        const targetHandle = edge?.targetHandle as 'applicability' | 'requirements'

        console.log(`🔧 Creating new ${node.type} node (${targetHandle}) for profile`)

        const position = calculateNodePosition(
          node.type,
          targetHandle || 'requirements',
          [...nodes, ...nodesToAdd], // Include existing nodes AND nodes being added
          edges, // Pass current edges
          clonedSpec.id, // Pass cloned spec ID
          {
            ...DEFAULT_LAYOUT_CONFIG,
            specPosition: offset,
            baseX: offset.x - 500,
            baseY: offset.y - 50,
          }
        )

        const clonedNode: GraphNode = {
          ...node,
          id: `${node.type}-${timestamp}-${index}`,
          position,
        }
        nodesToAdd.push(clonedNode)
        nodeIdMap.set(node.id, clonedNode.id)

        console.log(`✅ Created cloned node ${clonedNode.id} at:`, position)
      }
    })

    // Create edges using the actual node IDs
    const clonedEdges: GraphEdge[] = edges
      .filter((edge) => edge.target === selectedNode.id && relatedNodes.some((n) => n.id === edge.source))
      .map((edge, index) => {
        const sourceId = nodeIdMap.get(edge.source)
        const targetId = clonedSpec.id

        if (!sourceId) {
          console.warn('Missing node ID for cloned edge:', { edge })
          return null
        }

        return {
          id: `edge-${timestamp}-${index}`,
          source: sourceId,
          target: targetId,
          targetHandle: edge.targetHandle,
        }
      }).filter(Boolean) as GraphEdge[]

    takeSnapshot() // Capture BEFORE cloning profile
    setNodes((nds) => [...nds, clonedSpec, ...nodesToAdd])
    setEdges((eds) => [...eds, ...clonedEdges])
    setPendingSelectionIds([clonedSpec.id])
  }, [selectedNode, nodes, edges, takeSnapshot])

  const exportCanvas = useCallback(() => {
    try {
      const canvasData = {
        version: "1.0",
        metadata: {
          exportedAt: new Date().toISOString(),
          nodeCount: nodes.length,
          edgeCount: edges.length,
          ifcVersion: ifcVersion,
          ids: idsMetadata,
        },
        nodes: nodes.map((node) => ({
          id: node.id,
          type: node.type,
          position: node.position,
          data: node.data,
        })),
        edges: edges.map((edge) => ({
          id: edge.id,
          source: edge.source,
          target: edge.target,
          targetHandle: edge.targetHandle,
        })),
      }

      const blob = new Blob([JSON.stringify(canvasData, null, 2)], { type: "application/json" })
      const url = URL.createObjectURL(blob)
      const a = document.createElement("a")
      a.href = url
      a.download = `canvas-${new Date().toISOString().split('T')[0]}.json`
      a.click()
      URL.revokeObjectURL(url)

      setSavedContent(content)
      keepRevision("Exported canvas")
      alert("Canvas exported successfully!")
    } catch (error) {
      console.error("Canvas export failed:", error)
      alert(`Canvas export failed: ${error instanceof Error ? error.message : 'Unknown error'}`)
    }
  }, [nodes, edges, ifcVersion, idsMetadata, content, keepRevision])

  const handleExportWithMetadata = useCallback((metadata?: IdsMetadata) => {
    try {
      const xml = convertGraphToIdsXml(nodes, edges, {
        pretty: true,
        ...(metadata && { metadata })
      })
      if (metadata) setIdsMetadata(metadata)

      const blob = new Blob([xml], { type: "application/xml" })
      const url = URL.createObjectURL(blob)
      const a = document.createElement("a")
      a.href = url
      a.download = `specification-${new Date().toISOString().split('T')[0]}.ids`
      a.click()
      URL.revokeObjectURL(url)

      const exported: EditorState = metadata ? { ...currentState, idsMetadata: metadata } : currentState
      // The file leaves out what is wired to no specification, so that is not saved yet
      const specIds = nodes.filter((node) => node.type === "spec").map((node) => node.id)
      if (extractSpecifications(nodes, edges, specIds).nodes.length === nodes.length) setSavedContent(fingerprint(exported))
      keepRevision("Exported IDS", exported)
      alert("IDS XML exported successfully!")
    } catch (error) {
      console.error("IDS export failed:", error)
      alert(`IDS export failed: ${error instanceof Error ? error.message : 'Unknown error'}`)
    }
  }, [nodes, edges, currentState, keepRevision])

  const exportIdsXml = useCallback(() => {
    setExportDialogOpen(true)
  }, [])

  // One specification as a file of its own, e.g. to move it to another IDS
  const exportSelectedSpecification = useCallback(() => {
    const spec = nodes.find((node) => node.id === selectedNode?.id && node.type === "spec")
    if (!spec) return
    try {
      const part = extractSpecifications(nodes, edges, [spec.id])
      const name = (spec.data as { name?: string }).name || "Specification"
      const xml = convertGraphToIdsXml(part.nodes, part.edges, {
        pretty: true,
        metadata: { ...idsMetadata, title: name },
      })
      const url = URL.createObjectURL(new Blob([xml], { type: "application/xml" }))
      const a = document.createElement("a")
      a.href = url
      a.download = `${name.replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-+|-+$/g, "") || "specification"}.ids`
      a.click()
      URL.revokeObjectURL(url)
    } catch (error) {
      console.error("IDS export failed:", error)
      alert(`IDS export failed: ${error instanceof Error ? error.message : "Unknown error"}`)
    }
  }, [nodes, edges, selectedNode, idsMetadata])

  // Human-readable report (#60): render the current IDS as a print-ready HTML
  // document (cover + one page per specification) and open it in a new tab, so
  // it can be saved to PDF and attached to EIRs / BEPs. Built from the canonical
  // exported XML so it always matches what gets validated.
  const handleGenerateReport = useCallback(() => {
    try {
      const xml = convertGraphToIdsXml(nodes, edges, {
        pretty: false,
        ...(idsMetadata && { metadata: idsMetadata }),
      })
      const html = generateIdsReportHtml(xml, {
        generatedAt: new Date().toISOString().split("T")[0],
      })
      const blob = new Blob([html], { type: "text/html" })
      const url = URL.createObjectURL(blob)
      const win = window.open(url, "_blank", "noopener,noreferrer")
      if (!win) {
        // Popup blocked — fall back to downloading the report file.
        const a = document.createElement("a")
        a.href = url
        a.download = "ids-report.html"
        a.click()
      }
      // Give the new tab / download time to read the blob before revoking.
      setTimeout(() => URL.revokeObjectURL(url), 15000)
    } catch (error) {
      console.error("Report generation failed:", error)
      alert(`Report generation failed: ${error instanceof Error ? error.message : "Unknown error"}`)
    }
  }, [nodes, edges, idsMetadata])

  // Core canvas-JSON import, shared by the file picker and drag-and-drop (#57).
  const importCanvasFile = useCallback((file: File) => {
    const reader = new FileReader()
    reader.onload = (e) => {
      try {
        const content = e.target?.result as string
        const canvasData = JSON.parse(content)

        // Validate the imported data structure
        if (!canvasData.nodes || !Array.isArray(canvasData.nodes)) {
          throw new Error("Invalid canvas file: missing or invalid nodes array")
        }
        if (!canvasData.edges || !Array.isArray(canvasData.edges)) {
          throw new Error("Invalid canvas file: missing or invalid edges array")
        }

        // Update the canvas with imported data
        keepRevision(`Before opening ${file.name}`)
        takeSnapshot()
        setNodes(canvasData.nodes)
        setEdges(canvasData.edges)
        setSelectedNode(null)
        setIdsMetadata(null)

        // Auto-select the first spec node from the import so the user lands
        // on something meaningful in the inspector instead of "No Selection".
        const firstSpec = canvasData.nodes.find((n: GraphNode) => n.type === 'spec')
        if (firstSpec) setPendingSelectionIds([firstSpec.id])

        const savedMetadata = readMetadata(canvasData.metadata?.ids)
        if (savedMetadata) setIdsMetadata(savedMetadata)
        setSavedContent(fingerprint({
          nodes: canvasData.nodes,
          edges: canvasData.edges,
          ifcVersion: normalizeIfcVersion(canvasData.metadata?.ifcVersion) ?? ifcVersion,
          idsMetadata: savedMetadata,
        }))

        // Update IFC version if present in metadata
        const detectedVersion = normalizeIfcVersion(canvasData.metadata?.ifcVersion)
        if (detectedVersion) {
          setIfcVersion(detectedVersion)
        }

        alert(`Canvas imported successfully! Loaded ${canvasData.nodes.length} nodes and ${canvasData.edges.length} edges.`)
      } catch (error) {
        console.error("Import failed:", error)
        alert(`Import failed: ${error instanceof Error ? error.message : 'Invalid file format'}`)
      }
    }

    reader.readAsText(file)
  }, [normalizeIfcVersion, ifcVersion, setEdges, setIfcVersion, setNodes, setSelectedNode, takeSnapshot, keepRevision])

  const handleJsonFileImport = useCallback((event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    if (!file) return
    importCanvasFile(file)
    // Reset the input so the same file can be imported again
    event.target.value = ''
  }, [importCanvasFile])

  // Core IDS import, shared by the file picker and drag-and-drop (#57).
  const importIdsFile = useCallback((file: File) => {
    const reader = new FileReader()
    reader.onload = (e) => {
      try {
        const content = e.target?.result as string
        const { nodes: importedNodes, edges: importedEdges, ifcVersion: importedIfcVersion, metadata: importedMetadata } = convertIdsXmlToGraph(content)

        keepRevision(`Before opening ${file.name}`)
        takeSnapshot()
        setNodes(importedNodes)
        setEdges(importedEdges)
        setSelectedNode(null)
        const fileMetadata = readMetadata({ title: "", ...importedMetadata, fileName: file.name })
        setIdsMetadata(fileMetadata)
        setSavedContent(fingerprint({
          nodes: importedNodes,
          edges: importedEdges,
          ifcVersion: normalizeIfcVersion(importedIfcVersion) ?? ifcVersion,
          idsMetadata: fileMetadata,
        }))

        // Auto-select the first spec from the imported IDS — the user can
        // start reviewing/editing immediately without hunting for it.
        const firstSpec = importedNodes.find((n) => n.type === 'spec')
        if (firstSpec) setPendingSelectionIds([firstSpec.id])

        const detectedVersion = normalizeIfcVersion(importedIfcVersion)
        if (detectedVersion) {
          setIfcVersion(detectedVersion)
        }

        alert(`IDS imported successfully! Loaded ${importedNodes.length} nodes and ${importedEdges.length} edges.`)
      } catch (error) {
        console.error("IDS import failed:", error)
        alert(`IDS import failed: ${error instanceof Error ? error.message : 'Invalid IDS file format'}`)
      }
    }

    reader.readAsText(file)
  }, [normalizeIfcVersion, ifcVersion, setEdges, setIfcVersion, setNodes, setSelectedNode, takeSnapshot, keepRevision])

  const handleIdsFileImport = useCallback((event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    if (!file) return
    importIdsFile(file)
    event.target.value = ''
  }, [importIdsFile])

  // Read another IDS file to add some of its specifications to this one
  const handleAddSpecificationsFile = useCallback(async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    try {
      const graph = convertIdsXmlToGraph(await file.text())
      if (!graph.nodes.some((node) => node.type === "spec")) throw new Error("The file has no specifications")
      setIncoming({ fileName: file.name, graph })
    } catch (error) {
      console.error("IDS import failed:", error)
      alert(`IDS import failed: ${error instanceof Error ? error.message : 'Invalid IDS file format'}`)
    }
  }, [])

  /** Add a part to the canvas as one undo step, then select and show its first specification. */
  const addPart = useCallback((part: GraphPart) => {
    takeSnapshot()
    setNodes((nds) => [...nds, ...part.nodes])
    setEdges((eds) => [...eds, ...part.edges])
    const specIds = part.nodes.filter((node) => node.type === "spec").map((node) => node.id)
    setPendingSelectionIds(specIds)
    setPendingFocusNodeId(specIds[0] ?? null)
  }, [takeSnapshot])

  const restoreRevision = useCallback((revision: Revision) => {
    keepRevision("Before restoring a revision")
    takeSnapshot()
    setNodes(revision.nodes)
    setEdges(revision.edges)
    setIdsMetadata(readMetadata(revision.idsMetadata))
    const version = normalizeIfcVersion(revision.ifcVersion)
    if (version) setIfcVersion(version)
  }, [keepRevision, takeSnapshot, normalizeIfcVersion])

  const handleNodeMove = useCallback((updates: Array<{ id: string; position: { x: number; y: number } }>) => {
    const positionMap = new Map(updates.map(({ id, position }) => [id, position]))
    setNodes((nds) =>
      nds.map((node) => {
        const newPosition = positionMap.get(node.id)
        return newPosition ? { ...node, position: newPosition } : node
      }),
    )
    // Don't take snapshot during drag - only on drag stop
  }, [])

  const handleNodeDragStart = useCallback(() => {
    takeSnapshot() // Capture before drag starts
  }, [takeSnapshot])

  const handleConnect = useCallback((sourceId: string, targetId: string, targetHandle?: string) => {
    takeSnapshot() // Capture BEFORE connecting
    const newEdge: GraphEdge = {
      id: `edge-${Date.now()}`,
      source: sourceId,
      target: targetId,
      targetHandle,
    }
    setEdges((eds) => [...eds, newEdge])
  }, [takeSnapshot])

  const handleNodesDelete = useCallback((nodeIds: string[]) => {
    takeSnapshot() // Capture BEFORE deletion
    setNodes((nds) => nds.filter(node => !nodeIds.includes(node.id)))
    // Also remove edges connected to deleted nodes
    setEdges((eds) =>
      eds.filter(edge => !nodeIds.includes(edge.source) && !nodeIds.includes(edge.target))
    )
  }, [takeSnapshot])

  const handleEdgesDelete = useCallback((edgeIds: string[]) => {
    takeSnapshot() // Capture BEFORE deletion
    setEdges((eds) => eds.filter(edge => !edgeIds.includes(edge.id)))
  }, [takeSnapshot])

  // Duplicate the given nodes (and any edges entirely contained within the selection),
  // returning the IDs of the newly-created nodes so callers can update selection state.
  const duplicateNodes = useCallback((
    sourceNodes: GraphNode[],
    sourceEdges: GraphEdge[],
    offset: { x: number; y: number } = { x: 40, y: 40 },
  ): string[] => {
    if (sourceNodes.length === 0) return []
    takeSnapshot() // Capture BEFORE duplication

    const timestamp = Date.now()
    const idMap = new Map<string, string>()

    const newNodes: GraphNode[] = sourceNodes.map((node, index) => {
      const newId = `${node.type}-${timestamp}-${index}`
      idMap.set(node.id, newId)
      return {
        ...node,
        id: newId,
        position: { x: node.position.x + offset.x, y: node.position.y + offset.y },
        data: JSON.parse(JSON.stringify(node.data)) as NodeData,
      }
    })

    const newEdges: GraphEdge[] = sourceEdges
      .filter((edge) => idMap.has(edge.source) && idMap.has(edge.target))
      .map((edge, index) => ({
        id: `edge-${timestamp}-dup-${index}`,
        source: idMap.get(edge.source)!,
        target: idMap.get(edge.target)!,
        targetHandle: edge.targetHandle,
      }))

    setNodes((nds) => [...nds, ...newNodes])
    if (newEdges.length > 0) {
      setEdges((eds) => [...eds, ...newEdges])
    }

    const newIds = newNodes.map((n) => n.id)
    setPendingSelectionIds(newIds)
    return newIds
  }, [takeSnapshot])

  const duplicateSelection = useCallback((nodeIds: string[]) => {
    const selected = nodes.filter((node) => nodeIds.includes(node.id))
    if (selected.every((node) => node.type === "spec")) {
      addPart(duplicateSpecifications(nodes, edges, nodeIds))
    } else {
      duplicateNodes(selected, edges.filter((edge) => nodeIds.includes(edge.source) && nodeIds.includes(edge.target)))
    }
  }, [nodes, edges, addPart, duplicateNodes])

  const disconnectNodes = useCallback((nodeIds: string[]) => {
    takeSnapshot()
    setEdges((eds) => eds.filter((edge) => !nodeIds.includes(edge.source) && !nodeIds.includes(edge.target)))
  }, [takeSnapshot])

  // Convert a single facet field carrying multiple values (e.g. "[R60, R90]")
  // into an enumeration restriction node that sits between the facet and the
  // spec it feeds. Clears the facet's field after conversion.
  const convertValueToRestriction = useCallback((
    facetNodeId: string,
    fieldName: string,
    values: string[],
  ) => {
    const facet = nodes.find((n) => n.id === facetNodeId)
    if (!facet) return
    const cleanValues = values.map((v) => v.trim()).filter(Boolean)
    if (cleanValues.length === 0) return

    takeSnapshot()

    const timestamp = Date.now()
    const restrictionId = `restriction-${timestamp}`

    // Position the restriction immediately to the right of the facet
    const restrictionNode: GraphNode = {
      id: restrictionId,
      type: 'restriction',
      position: { x: facet.position.x + 280, y: facet.position.y },
      data: {
        restrictionType: 'enumeration',
        values: cleanValues,
      } as NodeData,
    }

    setNodes((nds) =>
      nds.map((node) =>
        node.id === facetNodeId
          ? { ...node, data: { ...node.data, [fieldName]: '' } }
          : node,
      ).concat(restrictionNode),
    )

    setEdges((eds) => {
      // Find the existing edge from facet -> spec (if any) and rewire through the restriction
      const directEdge = eds.find((e) => e.source === facetNodeId)
      const filtered = directEdge
        ? eds.filter((e) => e.id !== directEdge.id)
        : eds
      const newEdges: GraphEdge[] = [
        {
          id: `edge-${timestamp}-fr`,
          source: facetNodeId,
          target: restrictionId,
        },
      ]
      if (directEdge) {
        newEdges.push({
          id: `edge-${timestamp}-rs`,
          source: restrictionId,
          target: directEdge.target,
          targetHandle: directEdge.targetHandle,
        })
      }
      return [...filtered, ...newEdges]
    })

    // Auto-select the new Restriction node so the inspector lands on the
    // enumeration values for further editing.
    setPendingSelectionIds([restrictionId])
  }, [nodes, takeSnapshot])

  /**
   * Navigate to the node a validation error points at: select it (so the
   * inspector opens on it), center+zoom the canvas onto it, and remember the
   * offending field so the inspector can highlight/scroll to it. Wired to both
   * the canvas overlay and the inspector's issue list. The nonce makes clicking
   * the same error twice re-trigger the inspector's scroll/flash.
   */
  const handleIssueSelect = useCallback((nodeId: string, field?: string) => {
    setPendingSelectionIds([nodeId])
    setPendingFocusNodeId(nodeId)
    setActiveIssueField((prev) => ({ nodeId, field, nonce: (prev?.nonce ?? 0) + 1 }))
  }, [])

  /**
   * Select + fly the canvas to a node picked from the in-canvas search (#59).
   * Reuses the same pending-selection/focus mechanism as the validation-error
   * jump, minus the field flash (there's no offending field to highlight).
   */
  const handleLocateNode = useCallback((nodeId: string) => {
    setPendingSelectionIds([nodeId])
    setPendingFocusNodeId(nodeId)
  }, [])

  // ---- Drag & drop an IDS (or canvas) file onto the editor (#57) ----
  // Route a dropped file to the right importer by extension.
  const importDroppedFile = useCallback((file: File) => {
    const name = file.name.toLowerCase()
    if (name.endsWith('.ids') || name.endsWith('.xml')) {
      importIdsFile(file)
    } else if (name.endsWith('.json')) {
      importCanvasFile(file)
    } else {
      alert('Unsupported file. Drop an IDS (.ids / .xml) or canvas (.json) file.')
    }
  }, [importIdsFile, importCanvasFile])

  // Only react to OS file drags — not React Flow's own palette-node drags,
  // which carry an 'application/reactflow-node-type' payload instead of 'Files'.
  const isFileDrag = (e: React.DragEvent) =>
    Array.from(e.dataTransfer?.types ?? []).includes('Files')

  const handleFileDragEnter = useCallback((e: React.DragEvent) => {
    if (!isFileDrag(e)) return
    e.preventDefault()
    dragDepthRef.current += 1
    setIsFileDragOver(true)
  }, [])

  const handleFileDragOver = useCallback((e: React.DragEvent) => {
    if (!isFileDrag(e)) return
    e.preventDefault()
    e.dataTransfer.dropEffect = 'copy'
  }, [])

  const handleFileDragLeave = useCallback((e: React.DragEvent) => {
    if (!isFileDrag(e)) return
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1)
    if (dragDepthRef.current === 0) setIsFileDragOver(false)
  }, [])

  const handleFileDrop = useCallback((e: React.DragEvent) => {
    if (!isFileDrag(e)) return
    e.preventDefault()
    dragDepthRef.current = 0
    setIsFileDragOver(false)
    const file = e.dataTransfer.files?.[0]
    if (file) importDroppedFile(file)
  }, [importDroppedFile])

  // The selection is kept as a copy of the node, which undo doesn't reach
  const inspectedNode = nodes.find((node) => node.id === selectedNode?.id) ?? null

  return (
    <div
      className="relative flex flex-col h-full w-full overflow-hidden"
      onDragEnter={handleFileDragEnter}
      onDragOver={handleFileDragOver}
      onDragLeave={handleFileDragLeave}
      onDrop={handleFileDrop}
    >
      {/* Header row */}
      <header className="flex-none border-b border-border bg-background">
        <div className="flex items-center h-14 px-3 gap-3">
          {/* Left: Brand + Schema */}
          <div className="flex items-center gap-2 shrink-0">
            <div className="bg-card border border-border rounded-lg px-3 py-1.5 shadow-sm">
              <h1 className="text-sm font-semibold text-foreground whitespace-nowrap">IDS Spec Editor</h1>
            </div>
            <div className="hidden sm:block">
              <SchemaSwitcher version={ifcVersion} onVersionChange={changeIfcVersion} />
            </div>
          </div>

          {/* Center spacer - pushes controls to the right on desktop */}
          <div className="flex-1 min-w-0" />

          {/* Desktop Controls */}
          <div className="hidden lg:flex items-center gap-1.5">
            <TemplatesDialog onApplyTemplate={applyTemplate} />

            <div className="w-px h-6 bg-border mx-1" />

            <Button
              variant="outline"
              size="sm"
              className="gap-1.5 h-8 px-2.5 bg-card"
              onClick={undo}
              disabled={!canUndo}
              title="Undo (Ctrl+Z)"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span className="hidden xl:inline">Undo</span>
            </Button>
            <Button
              variant="outline"
              size="sm"
              className="gap-1.5 h-8 px-2.5 bg-card"
              onClick={redo}
              disabled={!canRedo}
              title="Redo (Ctrl+Shift+Z)"
            >
              <RotateCw className="h-3.5 w-3.5" />
              <span className="hidden xl:inline">Redo</span>
            </Button>

            <div className="w-px h-6 bg-border mx-1" />

            <Button
              variant="outline"
              size="sm"
              className="gap-1.5 h-8 px-2.5 bg-card"
              onClick={arrangeAll}
              title={
                arrangeMode === "stacked"
                  ? "Auto-arrange — vertical stack per specification"
                  : "Auto-arrange — grouped facets per specification"
              }
            >
              <Layout className="h-3.5 w-3.5" />
              <span className="hidden xl:inline">Arrange All</span>
            </Button>
            <Button
              variant={arrangeMode === "stacked" ? "default" : "outline"}
              size="sm"
              className="gap-1.5 h-8 px-2.5"
              onClick={toggleArrangeMode}
              title={
                arrangeMode === "stacked"
                  ? "Stacked layout active — click for grouped layout"
                  : "Grouped layout active — click to stack cards vertically per specification"
              }
              aria-pressed={arrangeMode === "stacked"}
            >
              <LayoutGrid className="h-3.5 w-3.5" />
              <span className="hidden xl:inline">
                {arrangeMode === "stacked" ? "Stacked" : "Grouped"}
              </span>
            </Button>
            <Button
              variant="outline"
              size="sm"
              className="gap-1.5 h-8 px-2.5 bg-card"
              onClick={cloneAsProfile}
              disabled={!selectedNode || selectedNode.type !== "spec"}
              title="Clone selected specification as profile variant"
            >
              <Copy className="h-3.5 w-3.5" />
              <span className="hidden xl:inline">Clone as Profile</span>
            </Button>

            <div className="w-px h-6 bg-border mx-1" />

            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" size="sm" className="gap-1.5 h-8 px-2.5 bg-card">
                  <Download className="h-3.5 w-3.5" />
                  <span className="hidden xl:inline">Export</span>
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem onClick={exportIdsXml}>
                  <FileText className="h-4 w-4 mr-2" />
                  Export IDS (.ids)
                </DropdownMenuItem>
                <DropdownMenuItem onClick={exportSelectedSpecification} disabled={inspectedNode?.type !== "spec"}>
                  <FileText className="h-4 w-4 mr-2" />
                  Export selected specification (.ids)
                </DropdownMenuItem>
                <DropdownMenuItem onClick={exportCanvas}>
                  <Download className="h-4 w-4 mr-2" />
                  Export Canvas (.json)
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem onClick={handleGenerateReport}>
                  <Printer className="h-4 w-4 mr-2" />
                  Human-readable report
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" size="sm" className="gap-1.5 h-8 px-2.5 bg-card">
                  <Upload className="h-3.5 w-3.5" />
                  <span className="hidden xl:inline">Import</span>
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem onClick={() => idsFileInputRef?.click()}>
                  <FileText className="h-4 w-4 mr-2" />
                  Import IDS (.ids)
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => jsonFileInputRef?.click()}>
                  <Upload className="h-4 w-4 mr-2" />
                  Import Canvas (.json)
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => addSpecificationsInputRef.current?.click()}>
                  <FilePlus2 className="h-4 w-4 mr-2" />
                  Add specifications from IDS…
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>

            <div className="w-px h-6 bg-border mx-1" />

            <Button
              asChild
              variant="outline"
              size="sm"
              className="gap-1.5 h-8 px-2.5 bg-card"
              title="View Documentation"
            >
              <Link href="/docs" target="_blank" rel="noopener noreferrer">
                <HelpCircle className="h-3.5 w-3.5" />
                <span className="hidden xl:inline">Help</span>
              </Link>
            </Button>
            <ThemeToggle />
          </div>

          {/* Tablet/Mobile Controls */}
          <div className="flex lg:hidden items-center gap-1.5">
            <Button
              variant="outline"
              size="sm"
              className="bg-card h-8 w-8 p-0"
              onClick={undo}
              disabled={!canUndo}
              title="Undo"
            >
              <RotateCcw className="h-4 w-4" />
            </Button>
            <Button
              variant="outline"
              size="sm"
              className="bg-card h-8 w-8 p-0"
              onClick={redo}
              disabled={!canRedo}
              title="Redo"
            >
              <RotateCw className="h-4 w-4" />
            </Button>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" size="sm" className="bg-card h-8 w-8 p-0">
                  <MoreVertical className="h-4 w-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-52">
                <div className="sm:hidden px-2 py-1.5">
                  <SchemaSwitcher version={ifcVersion} onVersionChange={changeIfcVersion} />
                </div>
                <DropdownMenuSeparator className="sm:hidden" />
                <DropdownMenuItem onClick={arrangeAll}>
                  <Layout className="h-4 w-4 mr-2" />
                  Arrange All
                </DropdownMenuItem>
                <DropdownMenuItem onClick={toggleArrangeMode}>
                  <LayoutGrid className="h-4 w-4 mr-2" />
                  {arrangeMode === "stacked" ? "Layout: Stacked" : "Layout: Grouped"}
                </DropdownMenuItem>
                <DropdownMenuItem
                  onClick={cloneAsProfile}
                  disabled={!selectedNode || selectedNode.type !== "spec"}
                >
                  <Copy className="h-4 w-4 mr-2" />
                  Clone as Profile
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem onClick={exportIdsXml}>
                  <FileText className="h-4 w-4 mr-2" />
                  Export IDS (.ids)
                </DropdownMenuItem>
                <DropdownMenuItem onClick={exportSelectedSpecification} disabled={inspectedNode?.type !== "spec"}>
                  <FileText className="h-4 w-4 mr-2" />
                  Export selected specification (.ids)
                </DropdownMenuItem>
                <DropdownMenuItem onClick={exportCanvas}>
                  <Download className="h-4 w-4 mr-2" />
                  Export Canvas (.json)
                </DropdownMenuItem>
                <DropdownMenuItem onClick={handleGenerateReport}>
                  <Printer className="h-4 w-4 mr-2" />
                  Human-readable report
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem onClick={() => idsFileInputRef?.click()}>
                  <FileText className="h-4 w-4 mr-2" />
                  Import IDS (.ids)
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => jsonFileInputRef?.click()}>
                  <Upload className="h-4 w-4 mr-2" />
                  Import Canvas (.json)
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => addSpecificationsInputRef.current?.click()}>
                  <FilePlus2 className="h-4 w-4 mr-2" />
                  Add specifications from IDS…
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem asChild>
                  <Link href="/docs" target="_blank" rel="noopener noreferrer">
                    <HelpCircle className="h-4 w-4 mr-2" />
                    Help
                  </Link>
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
            <TemplatesDialog onApplyTemplate={applyTemplate} />
            <ThemeToggle />
          </div>

          <input
            ref={setJsonFileInputRef}
            type="file"
            accept=".json"
            onChange={handleJsonFileImport}
            className="hidden"
          />
          <input
            ref={setIdsFileInputRef}
            type="file"
            accept=".ids,.xml"
            onChange={handleIdsFileImport}
            className="hidden"
          />
          <input
            ref={addSpecificationsInputRef}
            id="add-specifications-file"
            type="file"
            accept=".ids,.xml"
            onChange={handleAddSpecificationsFile}
            className="hidden"
          />
        </div>
      </header>

      <EditorBreadcrumb
        metadata={idsMetadata}
        nodes={nodes}
        edges={edges}
        selectedNode={inspectedNode}
        unsaved={unsaved}
        onLocate={handleLocateNode}
        onOpenBulkEdit={() => setBulkEditOpen(true)}
        onOpenRevisions={() => setRevisionsOpen(true)}
      />

      {/* Content row - takes remaining space */}
      <ReactFlowProvider>
        <div className="flex flex-1 min-h-0 overflow-hidden">
          <NodePalette onAddNode={addNode} ifcVersion={ifcVersion} />
          <Group orientation="horizontal" className="flex-1 min-w-0">
            <Panel defaultSize="70%" minSize="30%" className="relative min-h-0">
              <GraphCanvas
                nodes={nodes}
                edges={edges}
                selectedNode={selectedNode}
                onNodeSelect={setSelectedNode}
                onNodeMove={handleNodeMove}
                onNodeDragStart={handleNodeDragStart}
                onConnect={handleConnect}
                onNodesDelete={handleNodesDelete}
                onEdgesDelete={handleEdgesDelete}
                onDuplicateNodes={duplicateNodes}
                onDuplicateSelection={duplicateSelection}
                onDisconnectNodes={disconnectNodes}
                onAddNode={addNode}
                pendingSelectionIds={pendingSelectionIds}
                onPendingSelectionConsumed={() => setPendingSelectionIds(null)}
                pendingFocusNodeId={pendingFocusNodeId}
                onPendingFocusConsumed={() => setPendingFocusNodeId(null)}
                onIssueSelect={handleIssueSelect}
                onLocateNode={handleLocateNode}
                validationState={validationState}
                isValidating={isValidating}
                isValidationDisabled={isValidationDisabled}
                onValidateNow={validateNow}
                arrangeMode={arrangeMode}
                ifcVersion={ifcVersion}
              />
            </Panel>
            <CustomPanelResizeHandle />
            <Panel defaultSize="30%" minSize="20%" maxSize="50%" className="min-w-0 min-h-0">
              <InspectorPanel
                selectedNode={inspectedNode}
                onUpdateNode={updateNodeData}
                validationState={validationState}
                onValidateNow={validateNow}
                isValidating={isValidating}
                isValidationDisabled={isValidationDisabled}
                ifcVersion={ifcVersion}
                nodes={nodes}
                edges={edges}
                onConvertValueToRestriction={convertValueToRestriction}
                onIssueSelect={handleIssueSelect}
                activeIssueField={activeIssueField}
              />
            </Panel>
          </Group>
        </div>
      </ReactFlowProvider>

      {/* Footer - fixed at bottom */}
      <AppFooter />
      <IdsExportDialog
        open={exportDialogOpen}
        onOpenChange={setExportDialogOpen}
        metadata={idsMetadata}
        onExport={handleExportWithMetadata}
      />
      {bulkEditOpen && (
        <BulkEditDialog
          nodes={nodes}
          edges={edges}
          onApply={(changed) => {
            takeSnapshot()
            setNodes(changed)
          }}
          onClose={() => setBulkEditOpen(false)}
        />
      )}
      {revisionsOpen && (
        <RevisionsDialog current={currentState} onRestore={restoreRevision} onClose={() => setRevisionsOpen(false)} />
      )}
      {incoming && (
        <AddSpecificationsDialog
          fileName={incoming.fileName}
          graph={incoming.graph}
          onAdd={(part) => addPart(copyBelow(nodes, part))}
          onClose={() => setIncoming(null)}
        />
      )}

      {/* Drop-to-open overlay while an OS file is dragged over the editor (#57) */}
      {isFileDragOver && (
        <div className="pointer-events-none absolute inset-0 z-50 flex items-center justify-center bg-background/80">
          <div className="flex flex-col items-center gap-3 rounded-2xl border-2 border-dashed border-primary/60 bg-card/95 px-10 py-8 shadow-xl">
            <Upload className="h-8 w-8 text-primary" />
            <div className="text-center">
              <div className="text-sm font-semibold text-foreground">Drop to open</div>
              <div className="text-xs text-muted-foreground">
                IDS (.ids / .xml) or canvas (.json)
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

function getDefaultNodeData(type: string, ifcVersion: IFCVersion = "IFC4X3_ADD2") {
  switch (type) {
    case "spec":
      return {
        name: "New Specification",
        ifcVersion,
        description: "",
      }
    case "entity":
      return {
        name: "IFCWALL",
        predefinedType: "",
      }
    case "property":
      return {
        propertySet: "Pset_WallCommon",
        baseName: "FireRating",
        dataType: "IFCLABEL",
        value: "",
      }
    case "attribute":
      return {
        name: "Name",
        value: "",
      }
    case "classification":
      return {
        system: "",
        value: "",
        uri: "",
      }
    case "material":
      return {
        value: "",
        uri: "",
      }
    case "partOf":
      return {
        entity: "IFCSPACE",
        relation: "",
      }
    case "restriction":
      return {
        restrictionType: "enumeration",
        values: [],
      }
    default:
      return {}
  }
}
