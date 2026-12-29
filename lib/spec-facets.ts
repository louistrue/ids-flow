import { getFieldRestriction, restrictionKey } from "./field-restrictions"
import type { EntityNodeData, GraphEdge, GraphNode, RestrictionNodeData } from "./graph-types"

export type SpecSection = "applicability" | "requirements"

/** A facet in a specification section, with the restriction node on its connection, if any. */
export interface SectionFacet {
  facet: GraphNode
  restriction?: GraphNode
}

function addEdge(map: Map<string, GraphEdge[]>, id: string, edge: GraphEdge) {
  const group = map.get(id)
  if (group) group.push(edge)
  else map.set(id, [edge])
}

/** Build once per operation. Rebuild after edits, even when the arrays are reused. */
export function createFacetIndex(nodes: GraphNode[], edges: GraphEdge[]) {
  const byId = new Map(nodes.map(node => [node.id, node]))
  const incoming = new Map<string, GraphEdge[]>()
  const outgoing = new Map<string, GraphEdge[]>()
  for (const edge of edges) {
    addEdge(incoming, edge.target, edge)
    addEdge(outgoing, edge.source, edge)
  }

  const incomingFor = (id: string) => incoming.get(id) ?? []
  const outgoingFor = (id: string) => outgoing.get(id) ?? []
  return {
    byId,
    outgoing,
    getSectionFacets: (specId: string, section: SpecSection) =>
      resolveSectionFacets(byId, incomingFor, outgoingFor, specId, section),
  }
}

/**
 * The facets wired into one section of a specification, either directly
 * (facet -> spec) or through a restriction (facet -> restriction -> spec).
 * A facet can feed several specifications, so its restriction is looked up for
 * this section only.
 */
export function getSectionFacets(
  nodes: GraphNode[],
  edges: GraphEdge[],
  specId: string,
  section: SpecSection,
): SectionFacet[] {
  // A single lookup needn't build adjacency maps for the entire graph.
  return resolveSectionFacets(
    new Map(nodes.map(node => [node.id, node])),
    id => edges.filter(edge => edge.target === id),
    id => edges.filter(edge => edge.source === id),
    specId,
    section,
  )
}

type EdgesFor = (id: string) => GraphEdge[]

function resolveSectionFacets(
  byId: Map<string, GraphNode>,
  incomingFor: EdgesFor,
  outgoingFor: EdgesFor,
  specId: string,
  section: SpecSection,
): SectionFacet[] {
  const found = new Map<string, SectionFacet>()

  for (const edge of incomingFor(specId)) {
    if (edge.targetHandle !== section) continue
    const source = byId.get(edge.source)
    if (!source) continue

    if (source.type === "restriction") {
      for (const incoming of incomingFor(source.id)) {
        const facet = byId.get(incoming.source)
        if (facet && !found.get(facet.id)?.restriction) found.set(facet.id, { facet, restriction: source })
      }
    } else if (!found.has(source.id)) {
      found.set(source.id, { facet: source, restriction: danglingRestriction(source.id, byId, outgoingFor) })
    }
  }

  return [...found.values()]
}

/** A restriction attached to the facet but not wired on to any specification. */
function danglingRestriction(facetId: string, byId: Map<string, GraphNode>, outgoingFor: EdgesFor): GraphNode | undefined {
  for (const edge of outgoingFor(facetId)) {
    const target = byId.get(edge.target)
    if (target?.type === "restriction" && outgoingFor(target.id).length === 0) return target
  }
  return undefined
}

/** One <ids:entity> facet: any of `names`, or whatever `nameRestriction` allows. */
export interface EntityFacet {
  names: string[]
  nameRestriction?: GraphNode
  predefinedType: string
  predefinedTypeRestriction?: RestrictionNodeData
  instructions: string[]
}

const unique = (values: string[]) => [...new Set(values)]

/** All entity names on an entity node, in the order the user listed them. */
export function getEntityNames(data: Partial<EntityNodeData>, restriction?: RestrictionNodeData): string[] {
  const listed = restriction?.restrictionType === "enumeration" ? restriction.values ?? [] : []
  return unique(
    [data.name, ...(data.alternativeNames ?? []), ...listed]
      .map(name => (name ?? "").trim().toUpperCase())
      .filter(Boolean),
  )
}

const typeKeyOf = (restriction: RestrictionNodeData | undefined, predefinedType: string) =>
  restriction ? restrictionKey(restriction) : predefinedType

/**
 * Combine the entity nodes of one section into as few IDS entity facets as
 * possible. Facets in a section are ANDed and an element has exactly one
 * class, so separate facets for IFCWALL and IFCSLAB can never both match. The
 * XSD also allows only one entity in applicability. Entity nodes side by side
 * therefore mean "any of these" and become one facet with a list of names.
 *
 * Nodes with different predefined types stay apart: a single facet would also
 * match the combinations nobody asked for. So do pattern and length
 * restrictions, which cannot be joined with a list.
 */
export function mergeEntityFacets(facets: SectionFacet[]): EntityFacet[] {
  const merged: EntityFacet[] = []

  for (const { facet, restriction } of facets) {
    if (facet.type !== "entity") continue
    const data = facet.data as unknown as EntityNodeData
    const restrictionData = restriction?.data as RestrictionNodeData | undefined
    // "None" was stored by the predefined type dropdown in earlier versions.
    const predefinedType = !data.predefinedType || data.predefinedType === "None" ? "" : data.predefinedType
    const predefinedTypeRestriction = getFieldRestriction(data, "predefinedType")
    const typeKey = typeKeyOf(predefinedTypeRestriction, predefinedType)
    const instructions = data.instructions ? [data.instructions] : []

    if (restriction && (restrictionData?.restrictionType !== "enumeration" || restrictionData.additional)) {
      merged.push({ names: [], nameRestriction: restriction, predefinedType, predefinedTypeRestriction, instructions })
      continue
    }

    const names = getEntityNames(data, restrictionData)
    const match = merged.find(m =>
      !m.nameRestriction && typeKeyOf(m.predefinedTypeRestriction, m.predefinedType) === typeKey)
    if (match) {
      match.names = unique([...match.names, ...names])
      match.instructions = unique([...match.instructions, ...instructions])
    } else {
      merged.push({ names, predefinedType, predefinedTypeRestriction, instructions })
    }
  }

  return merged
}
