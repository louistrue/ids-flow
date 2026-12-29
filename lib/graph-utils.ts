import type { GraphNode, GraphEdge } from "./graph-types"
import type { ArrangeMode } from "./node-layout"
import { createFacetIndex, getSectionFacets, mergeEntityFacets, type SectionFacet, type SpecSection } from "./spec-facets"

type FirstEdge = (id: string) => GraphEdge | undefined
type SectionLookup = (specId: string, section: SpecSection) => SectionFacet[]

/**
 * Find the specification a facet feeds, directly or through a restriction.
 */
export function getConnectedSpec(facetNodeId: string, nodes: GraphNode[], edges: GraphEdge[]): string | null {
  return connectedSpec(
    facetNodeId,
    id => edges.find(edge => edge.source === id),
    id => nodes.find(node => node.id === id)?.type === "restriction",
  )
}

function connectedSpec(facetNodeId: string, firstEdge: FirstEdge, isRestriction: (id: string) => boolean) {
  const next = firstEdge(facetNodeId)?.target
  if (!next) return null
  if (!isRestriction(next)) return next
  return firstEdge(next)?.target ?? null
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
  const entityNames = contextNames(facetNodeId, specNodeId, (id, section) => getSectionFacets(nodes, edges, id, section))
  return { entityNames, specNodeId }
}

function contextNames(facetNodeId: string, specNodeId: string | null, sectionFacets: SectionLookup): string[] {
  if (!specNodeId) return []

  for (const section of ["applicability", "requirements"] as const) {
    const others = sectionFacets(specNodeId, section).filter(f => f.facet.id !== facetNodeId)
    const entityNames = [...new Set(mergeEntityFacets(others).flatMap(entity => entity.names))]
    if (entityNames.length > 0) return entityNames
  }
  return []
}

/** "IFCWALL", or "IFCWALL +2" for a list. */
export function formatEntityNames(names: string[]): string {
  return names.length > 1 ? `${names[0]} +${names.length - 1}` : names[0] ?? ""
}

/**
 * Check if a node is connected to a specification's requirements section
 */
export function isInRequirementsSection(nodeId: string, edges: GraphEdge[]): boolean {
  return targetsRequirements(nodeId, id => edges.find(edge => edge.source === id))
}

function targetsRequirements(nodeId: string, firstEdge: FirstEdge): boolean {
  const direct = firstEdge(nodeId)
  if (!direct) return false
  // This check follows handles even if the intermediate node is missing or isn't a restriction.
  return direct.targetHandle === "requirements" || firstEdge(direct.target)?.targetHandle === "requirements"
}

/** Prepare the canvas data once per graph or arrangement change, before focus and validation overlays. */
export function prepareCanvasNodes(nodes: GraphNode[], edges: GraphEdge[], arrangeMode: ArrangeMode) {
  const { byId, outgoing, getSectionFacets } = createFacetIndex(nodes, edges)
  const firstEdge = (id: string) => outgoing.get(id)?.[0]

  // Section resolution uses the last node per ID. Target checks historically use
  // Array.find, so keep a separate first match only when IDs collide.
  let firstById = byId
  if (byId.size !== nodes.length) {
    firstById = new Map()
    for (const node of nodes) {
      if (!firstById.has(node.id)) firstById.set(node.id, node)
    }
  }
  const isRestriction = (id: string) => firstById.get(id)?.type === "restriction"

  return nodes.map(node => {
    const specId = connectedSpec(node.id, firstEdge, isRestriction)
    const names = contextNames(node.id, specId, getSectionFacets)
    // Any attached restriction suppresses the wildcard hint, even on a later edge.
    const hasRestriction = outgoing.get(node.id)?.some(edge => isRestriction(edge.target)) ?? false
    return {
      id: node.id,
      type: node.type,
      position: node.position,
      data: {
        ...node.data,
        entityContext: formatEntityNames(names),
        isInRequirements: targetsRequirements(node.id, firstEdge),
        hasRestriction,
        arrangeMode,
      },
    }
  })
}
