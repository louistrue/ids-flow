/**
 * Earlier states of the canvas, kept in this browser so that an import or a
 * wrong turn can be taken back later than undo reaches.
 */
import { fingerprint, specificationContent, type EditorState, type GraphPart } from "./spec-graph"

const STORAGE_KEY = "idsedit-revisions"
const MAX_REVISIONS = 20

export interface Revision extends EditorState {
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

// A browser that blocks site data throws as soon as `localStorage` is read, so
// every function reads it inside its own try block.

/** Newest first. */
export function loadRevisions(from?: Store): Revision[] {
  try {
    const stored: unknown = JSON.parse((from ?? localStorage).getItem(STORAGE_KEY) ?? "[]")
    return Array.isArray(stored) ? stored.filter(isRevision) : []
  } catch {
    return []
  }
}

/** Write the list, giving up the oldest revisions if the browser has no room for all. */
function write(revisions: Revision[], target?: Store): boolean {
  for (let count = Math.min(revisions.length, MAX_REVISIONS); count > 0; count--) {
    try {
      (target ?? localStorage).setItem(STORAGE_KEY, JSON.stringify(revisions.slice(0, count)))
      return true
    } catch {
      // Too large, or storage is blocked: try again with one less
    }
  }
  return false
}

/**
 * Keep the state as a revision. Returns false if the browser refused to store
 * it. An empty canvas, or one equal to the newest revision, is not stored again.
 */
export function saveRevision(state: EditorState, reason: string, target?: Store): boolean {
  if (state.nodes.length === 0) return true
  const revisions = loadRevisions(target)
  const [newest] = revisions
  if (newest && fingerprint(newest) === fingerprint(state)) return true
  const savedAt = new Date().toISOString()
  const revision: Revision = { ...state, id: `${savedAt}-${Math.random().toString(36).slice(2, 8)}`, savedAt, reason }
  return write([revision, ...revisions], target)
}

/** Returns false if the browser does not let the page touch its storage. */
export function clearRevisions(target?: Pick<Storage, "removeItem">): boolean {
  try {
    (target ?? localStorage).removeItem(STORAGE_KEY)
    return true
  } catch {
    return false
  }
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
  current: GraphPart,
  target: GraphPart,
): RevisionDiff {
  const list = ({ nodes, edges }: GraphPart) =>
    nodes
      .filter(node => node.type === "spec")
      .map(node => ({
        name: String((node.data as { name?: string }).name || "Untitled specification"),
        content: specificationContent(nodes, edges, node),
      }))
  const left = list(current)
  const diff: RevisionDiff = { added: [], removed: [], changed: [], unchanged: 0 }

  // Match by content, then by name. Ids say nothing: importing a file gives them out afresh.
  const pending = list(target)
  for (const key of ["content", "name"] as const) {
    for (const spec of [...pending]) {
      const index = left.findIndex(other => other[key] === spec[key])
      if (index < 0) continue
      left.splice(index, 1)
      pending.splice(pending.indexOf(spec), 1)
      if (key === "content") diff.unchanged++
      else diff.changed.push(spec.name)
    }
  }
  diff.added = pending.map(spec => spec.name)
  diff.removed = left.map(spec => spec.name)
  return diff
}
