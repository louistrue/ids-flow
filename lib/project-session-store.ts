/**
 * Project Session Store
 *
 * Persists project state (nodes, edges, ifcVersion) to sessionStorage so that
 * navigating away from the editor (e.g. to /docs) and back does not discard
 * the user's work. sessionStorage is scoped to the browser tab and cleared
 * when the tab is closed, which is the appropriate lifetime for unsaved work.
 */

import type { GraphNode, GraphEdge, IdsMetadata } from "./graph-types"
import type { ArrangeMode } from "./node-layout"

const STORAGE_KEY = "idsedit-project-state"

interface ProjectState {
  nodes: GraphNode[]
  edges: GraphEdge[]
  ifcVersion: string
  // Optional so older sessionStorage payloads (from versions before the
  // arrange-mode toggle existed) still parse cleanly and fall back to the
  // default "grouped" layout on load.
  arrangeMode?: ArrangeMode
  // Optional for the same reason
  idsMetadata?: IdsMetadata | null
  /** Fingerprint of the canvas when it was last opened from or exported to a file. */
  savedContent?: string
}

/**
 * File metadata from a stored canvas. It may have been edited by hand, so keep
 * only the texts. Null without a title.
 */
export function readMetadata(value: unknown): IdsMetadata | null {
  const source = value as Record<string, unknown> | null | undefined
  if (typeof source?.title !== "string") return null
  const metadata: IdsMetadata = { title: source.title }
  for (const key of ["copyright", "version", "description", "author", "date", "purpose", "milestone", "fileName"] as const) {
    const field = source[key]
    if (typeof field === "string" || typeof field === "number") metadata[key] = String(field)
  }
  return metadata
}

let cache: ProjectState | null | undefined = undefined

/**
 * Load project state from sessionStorage.
 * Returns null if nothing is stored or the data is invalid.
 * The result is cached for the lifetime of the module so multiple
 * useState initialisers don't each parse JSON independently.
 */
export function loadProjectState(): ProjectState | null {
  if (cache !== undefined) return cache

  try {
    if (typeof window === "undefined") {
      cache = null
      return null
    }

    const raw = sessionStorage.getItem(STORAGE_KEY)
    if (!raw) {
      cache = null
      return null
    }

    const parsed = JSON.parse(raw)

    if (
      !Array.isArray(parsed.nodes) ||
      !Array.isArray(parsed.edges) ||
      typeof parsed.ifcVersion !== "string"
    ) {
      cache = null
      return null
    }

    const arrangeMode: ArrangeMode | undefined =
      parsed.arrangeMode === "stacked" || parsed.arrangeMode === "grouped"
        ? parsed.arrangeMode
        : undefined

    cache = {
      nodes: parsed.nodes,
      edges: parsed.edges,
      ifcVersion: parsed.ifcVersion,
      arrangeMode,
      idsMetadata: readMetadata(parsed.idsMetadata),
      savedContent: typeof parsed.savedContent === "string" ? parsed.savedContent : undefined,
    }
    return cache
  } catch {
    cache = null
    return null
  }
}

/**
 * Save project state to sessionStorage.
 */
export function saveProjectState(
  nodes: GraphNode[],
  edges: GraphEdge[],
  ifcVersion: string,
  arrangeMode?: ArrangeMode,
  idsMetadata?: IdsMetadata | null,
  savedContent?: string,
): void {
  try {
    if (typeof window === "undefined") return

    const state: ProjectState = { nodes, edges, ifcVersion, arrangeMode, idsMetadata, savedContent }
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(state))
    // Keep cache in sync
    cache = state
  } catch (error) {
    console.warn("Failed to save project state to sessionStorage:", error)
  }
}
