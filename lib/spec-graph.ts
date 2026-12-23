import type { GraphEdge, GraphNode, NodeData } from "./graph-types"
import { DEFAULT_LAYOUT_CONFIG } from "./node-layout"
import { getEntityNames, getSectionFacets, type SpecSection } from "./spec-facets"

/** Part of a canvas: some nodes and the connections between them. */
export interface GraphPart {
  nodes: GraphNode[]
  edges: GraphEdge[]
}

const TYPE_LABELS: Record<string, string> = {
  spec: "Specification",
  entity: "Entity",
  property: "Property",
  attribute: "Attribute",
  classification: "Classification",
  material: "Material",
  partOf: "Part Of",
  restriction: "Restriction",
}

export const nodeTypeLabel = (type: string) => TYPE_LABELS[type] ?? type

/** A short text for a node, e.g. "Pset_WallCommon.FireRating". Empty if the node has no text yet. */
export function nodeText(node: GraphNode): string {
  const data = node.data as Record<string, unknown>
  const text = (key: string) => (typeof data[key] === "string" ? (data[key] as string) : "")
  switch (node.type) {
    case "entity":
      return getEntityNames(data).join(", ")
    case "property":
      return [text("propertySet"), text("baseName")].filter(Boolean).join(".")
    case "classification":
      return [text("system"), text("value")].filter(Boolean).join(" ")
    case "material":
      return text("value")
    case "partOf":
      return text("entity")
    case "restriction":
      return text("restrictionType")
    default:
      return text("name")
  }
}

/** The specifications a node belongs to: itself, or those it feeds directly or through a restriction. */
export function specsOf(nodeId: string, nodes: GraphNode[], edges: GraphEdge[]): GraphNode[] {
  const reached = new Set([nodeId])
  for (const id of reached) {
    for (const edge of edges) if (edge.source === id) reached.add(edge.target)
  }
  return nodes.filter(node => node.type === "spec" && reached.has(node.id))
}

/** The given specifications with every facet and restriction wired to them. */
export function extractSpecifications(nodes: GraphNode[], edges: GraphEdge[], specIds: string[]): GraphPart {
  const typeOf = new Map(nodes.map(node => [node.id, node.type]))
  const ids = new Set(specIds.filter(id => typeOf.get(id) === "spec"))
  const found = new Set<GraphEdge>()

  for (const id of ids) {
    for (const edge of edges) {
      if (edge.target === id && typeOf.has(edge.source)) {
        ids.add(edge.source)
        found.add(edge)
      }
    }
  }
  // A restriction that hangs on a facet without leading on still applies to it
  for (const edge of edges) {
    const hangs = typeOf.get(edge.target) === "restriction" && !edges.some(e => e.source === edge.target)
    if (hangs && ids.has(edge.source)) {
      ids.add(edge.target)
      found.add(edge)
    }
  }

  return { nodes: nodes.filter(node => ids.has(node.id)), edges: edges.filter(edge => found.has(edge)) }
}

let copies = 0

/** An independent copy with new ids, moved by `offset`. */
export function copyGraph({ nodes, edges }: GraphPart, offset: { x: number; y: number }): GraphPart {
  const stamp = `${Date.now()}-${copies++}`
  const newIds = new Map(nodes.map((node, index) => [node.id, `${node.type}-${stamp}-${index}`]))
  return {
    nodes: nodes.map(node => ({
      id: newIds.get(node.id)!,
      type: node.type,
      position: { x: node.position.x + offset.x, y: node.position.y + offset.y },
      data: JSON.parse(JSON.stringify(node.data)) as NodeData,
    })),
    edges: edges.map((edge, index) => ({
      id: `edge-${stamp}-${index}`,
      source: newIds.get(edge.source)!,
      target: newIds.get(edge.target)!,
      targetHandle: edge.targetHandle,
    })),
  }
}

/** Copy `part` to the free area below everything already on the canvas. */
export function copyBelow(nodes: GraphNode[], part: GraphPart): GraphPart {
  if (nodes.length === 0 || part.nodes.length === 0) return copyGraph(part, { x: 0, y: 0 })
  const bottom = Math.max(...nodes.map(node => node.position.y))
  const top = Math.min(...part.nodes.map(node => node.position.y))
  return copyGraph(part, { x: 0, y: bottom - top + DEFAULT_LAYOUT_CONFIG.verticalSpacing * 2 })
}

/**
 * Copies of the given specifications, each with its own facets and
 * restrictions. The copy gets another name and no identifier, since an
 * identifier stands for one specification.
 */
export function duplicateSpecifications(nodes: GraphNode[], edges: GraphEdge[], specIds: string[]): GraphPart {
  const copy: GraphPart = { nodes: [], edges: [] }
  for (const specId of specIds) {
    const one = copyBelow([...nodes, ...copy.nodes], extractSpecifications(nodes, edges, [specId]))
    for (const node of one.nodes) {
      if (node.type !== "spec") continue
      const data = node.data as Record<string, unknown>
      node.data = { ...data, name: `${data.name || "Specification"} (copy)`, identifier: undefined } as NodeData
    }
    copy.nodes.push(...one.nodes)
    copy.edges.push(...one.edges)
  }
  return copy
}

const SECTIONS: SpecSection[] = ["applicability", "requirements"]

/** JSON with sorted keys and without empty fields, so that equal content gives equal text. */
export function canonical(value: unknown): string {
  return JSON.stringify(value, (_key, item) =>
    item && typeof item === "object" && !Array.isArray(item)
      ? Object.fromEntries(
          Object.entries(item)
            .filter(([, field]) => field !== undefined && field !== null && field !== "")
            .sort(([a], [b]) => (a < b ? -1 : 1)),
        )
      : item,
  )
}

/** What a specification says, whatever the ids and positions of its nodes are. */
export function specificationContent(nodes: GraphNode[], edges: GraphEdge[], spec: GraphNode): string {
  const sections = SECTIONS.map(section =>
    getSectionFacets(nodes, edges, spec.id, section)
      .map(({ facet, restriction }) => canonical([facet.type, facet.data, restriction?.data]))
      .sort(),
  )
  return canonical([spec.data, sections])
}

/** What the canvas says, ignoring where things are placed. Used to tell whether something was edited. */
export function graphContent(nodes: GraphNode[], edges: GraphEdge[]): string {
  return canonical([
    nodes.map(node => [node.id, node.type, node.data]),
    edges.map(edge => [edge.source, edge.target, edge.targetHandle]),
  ])
}
