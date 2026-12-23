import type { GraphNode, GraphEdge } from "./graph-types"
import { getSectionFacets, mergeEntityFacets } from "./spec-facets"

/**
 * Find the specification a facet feeds, directly or through a restriction.
 */
export function getConnectedSpec(facetNodeId: string, nodes: GraphNode[], edges: GraphEdge[]): string | null {
  const next = edges.find(e => e.source === facetNodeId)?.target
  if (!next) return null
  if (nodes.find(n => n.id === next)?.type !== "restriction") return next
  return edges.find(e => e.source === next)?.target ?? null
}

/**
 * The entities that provide context for a facet, e.g. to offer matching
 * property sets: those the specification applies to, else those it requires.
 */
export function getEntityContext(
  facetNodeId: string,
  nodes: GraphNode[],
  edges: GraphEdge[]
): { entityNames: string[]; specNodeId: string | null } {
  const specNodeId = getConnectedSpec(facetNodeId, nodes, edges)
  if (!specNodeId) return { entityNames: [], specNodeId }

  for (const section of ["applicability", "requirements"] as const) {
    const others = getSectionFacets(nodes, edges, specNodeId, section).filter(f => f.facet.id !== facetNodeId)
    const entityNames = [...new Set(mergeEntityFacets(others).flatMap(entity => entity.names))]
    if (entityNames.length > 0) return { entityNames, specNodeId }
  }
  return { entityNames: [], specNodeId }
}

/** "IFCWALL", or "IFCWALL +2" for a list. */
export function formatEntityNames(names: string[]): string {
  return names.length > 1 ? `${names[0]} +${names.length - 1}` : names[0] ?? ""
}

/**
 * Check if a node is connected to a specification's requirements section
 */
export function isInRequirementsSection(nodeId: string, edges: GraphEdge[]): boolean {
  // Check if this node (or a restriction node it's connected to) targets a spec's requirements handle
  const directEdge = edges.find(e => e.source === nodeId)
  if (directEdge?.targetHandle === 'requirements') {
    return true
  }

  // Check if connected through a restriction node
  const restrictionEdge = edges.find(e => e.source === nodeId)
  if (restrictionEdge) {
    const restrictionTargetEdge = edges.find(e => e.source === restrictionEdge.target)
    if (restrictionTargetEdge?.targetHandle === 'requirements') {
      return true
    }
  }

  return false
}
