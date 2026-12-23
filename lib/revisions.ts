/**
 * Earlier states of the canvas, kept in this browser so that an import or a
 * wrong turn can be taken back later than undo reaches.
 */
import type { GraphEdge, GraphNode, IdsMetadata } from "./graph-types"
import { canonical, graphContent, specificationContent } from "./spec-graph"

const STORAGE_KEY = "idsedit-revisions"
const MAX_REVISIONS = 20

export interface RevisionState {
  nodes: GraphNode[]
  edges: GraphEdge[]
  ifcVersion: string
  idsMetadata?: IdsMetadata | null
}

export interface Revision extends RevisionState {
  id: string
  savedAt: string
  /** Why it was saved, e.g. "Before importing walls.ids" */
  reason: string
}

type Store = Pick<Storage, "getItem" | "setItem">

const isRevision = (value: unknown): value is Revision => {
  const revision = value as Partial<Revision> | null
  return (
    !!revision &&
    typeof revision.id === "string" &&
    typeof revision.savedAt === "string" &&
    typeof revision.reason === "string" &&
    typeof revision.ifcVersion === "string" &&
    Array.isArray(revision.nodes) &&
    Array.isArray(revision.edges)
  )
}

/** Newest first. */
export function loadRevisions(store: Store = localStorage): Revision[] {
  try {
    const stored: unknown = JSON.parse(store.getItem(STORAGE_KEY) ?? "[]")
    return Array.isArray(stored) ? stored.filter(isRevision) : []
  } catch {
    return []
  }
}

/** Write the list, giving up the oldest revisions if the browser has no room for all. */
function store(revisions: Revision[], target: Store): boolean {
  for (let count = Math.min(revisions.length, MAX_REVISIONS); count > 0; count--) {
    try {
      target.setItem(STORAGE_KEY, JSON.stringify(revisions.slice(0, count)))
      return true
    } catch {
      // Too large: try again with one less
    }
  }
  return false
}

const content = ({ nodes, edges, ifcVersion, idsMetadata }: RevisionState) =>
  graphContent(nodes, edges) + canonical([ifcVersion, idsMetadata])

/**
 * Keep the state as a revision. Returns false if the browser refused to store
 * it. An empty canvas, or one equal to the newest revision, is not stored again.
 */
export function saveRevision(state: RevisionState, reason: string, target: Store = localStorage): boolean {
  if (state.nodes.length === 0) return true
  const revisions = loadRevisions(target)
  const [newest] = revisions
  if (newest && content(newest) === content(state)) return true
  const savedAt = new Date().toISOString()
  const revision: Revision = { ...state, id: `${savedAt}-${Math.random().toString(36).slice(2, 8)}`, savedAt, reason }
  return store([revision, ...revisions], target)
}

export function clearRevisions(target: Pick<Storage, "removeItem"> = localStorage): void {
  target.removeItem(STORAGE_KEY)
}

export interface RevisionDiff {
  /** Specifications that restoring brings back */
  added: string[]
  /** Specifications that restoring removes */
  removed: string[]
  /** Specifications that go back to an earlier content */
  changed: string[]
  unchanged: number
}

/** What restoring `target` does to the specifications in `current`. */
export function compareStates(
  current: Pick<RevisionState, "nodes" | "edges">,
  target: Pick<RevisionState, "nodes" | "edges">,
): RevisionDiff {
  const list = ({ nodes, edges }: Pick<RevisionState, "nodes" | "edges">) =>
    nodes
      .filter(node => node.type === "spec")
      .map(node => ({
        id: node.id,
        name: String((node.data as { name?: string }).name || "Untitled specification"),
        content: specificationContent(nodes, edges, node),
      }))
  const left = list(current)
  const diff: RevisionDiff = { added: [], removed: [], changed: [], unchanged: 0 }

  // Ids change when a file is imported again, so fall back to content, then to the name
  const pending = list(target)
  const pairs: [ReturnType<typeof list>[number], ReturnType<typeof list>[number]][] = []
  for (const key of ["id", "content", "name"] as const) {
    for (const spec of [...pending]) {
      const index = left.findIndex(other => other[key] === spec[key])
      if (index < 0) continue
      pairs.push([left.splice(index, 1)[0], spec])
      pending.splice(pending.indexOf(spec), 1)
    }
  }

  for (const [now, then] of pairs) {
    if (now.content === then.content) diff.unchanged++
    else diff.changed.push(now.name === then.name ? now.name : `${now.name} → ${then.name}`)
  }
  diff.added = pending.map(spec => spec.name)
  diff.removed = left.map(spec => spec.name)
  return diff
}
