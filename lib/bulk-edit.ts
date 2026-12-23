import type { GraphEdge, GraphNode, NodeData } from "./graph-types"
import { specsOf } from "./spec-graph"

export interface SharedField {
  type: string
  field: string
  label: string
  /** IDS wants these in capitals */
  upperCase?: boolean
}

export const SHARED_FIELDS: SharedField[] = [
  { type: "property", field: "propertySet", label: "Property set" },
  { type: "property", field: "baseName", label: "Property name" },
  { type: "property", field: "dataType", label: "Property data type", upperCase: true },
  { type: "property", field: "value", label: "Property value" },
  { type: "entity", field: "name", label: "Entity", upperCase: true },
  { type: "entity", field: "predefinedType", label: "Entity predefined type", upperCase: true },
  { type: "attribute", field: "name", label: "Attribute name" },
  { type: "attribute", field: "value", label: "Attribute value" },
  { type: "classification", field: "system", label: "Classification system" },
  { type: "classification", field: "value", label: "Classification code" },
  { type: "classification", field: "uri", label: "Classification URI" },
  { type: "material", field: "value", label: "Material" },
  { type: "material", field: "uri", label: "Material URI" },
  { type: "partOf", field: "entity", label: "Part Of entity", upperCase: true },
]

/** A facet that holds the value, with the specifications a change would reach. */
export interface Usage {
  node: GraphNode
  specs: GraphNode[]
}

/** The plain values of a field. A field with a restriction has none: the restriction is edited on its own. */
function valuesOf(node: GraphNode, { type, field }: SharedField): string[] {
  const data = node.data as Record<string, unknown>
  const restrictions = data.fieldRestrictions as Record<string, unknown> | undefined
  if (node.type !== type || restrictions?.[field]) return []
  const names = type === "entity" && field === "name" ? (data.alternativeNames as string[] | undefined) ?? [] : []
  return [data[field], ...names].filter((value): value is string => typeof value === "string" && value !== "")
}

/** Every value the field has on the canvas, with the number of facets that use it, most used first. */
export function listValues(nodes: GraphNode[], field: SharedField): { value: string; count: number }[] {
  const counts = new Map<string, number>()
  for (const node of nodes) {
    for (const value of new Set(valuesOf(node, field))) counts.set(value, (counts.get(value) ?? 0) + 1)
  }
  return [...counts]
    .map(([value, count]) => ({ value, count }))
    .sort((a, b) => b.count - a.count || a.value.localeCompare(b.value))
}

export function findUsages(nodes: GraphNode[], edges: GraphEdge[], field: SharedField, value: string): Usage[] {
  return nodes
    .filter(node => valuesOf(node, field).includes(value))
    .map(node => ({ node, specs: specsOf(node.id, nodes, edges) }))
}

/** Replace `from` by `to` in the given facets. */
export function replaceValue(
  nodes: GraphNode[],
  field: SharedField,
  from: string,
  to: string,
  nodeIds: ReadonlySet<string>,
): GraphNode[] {
  const target = field.upperCase ? to.trim().toUpperCase() : to.trim()
  const swap = (value: unknown) => (value === from ? target : value)

  return nodes.map(node => {
    if (!nodeIds.has(node.id) || !valuesOf(node, field).includes(from)) return node
    const data = node.data as Record<string, unknown>
    const changed: Record<string, unknown> = { ...data, [field.field]: swap(data[field.field]) }
    if (field.field === "name" && Array.isArray(data.alternativeNames)) {
      changed.alternativeNames = [...new Set(data.alternativeNames.map(swap))].filter(name => name !== changed.name)
    }
    return { ...node, data: changed as NodeData }
  })
}
