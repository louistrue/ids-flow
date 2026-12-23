import { XMLParser } from "fast-xml-parser"
import type { GraphNode, GraphEdge, RestrictionNodeData, Cardinality, IdsMetadata } from "./graph-types"
import type { FieldRestrictions } from "./field-restrictions"
import { DEFAULT_LAYOUT_CONFIG, calculateNodePosition, type LayoutConfig } from "./node-layout"

export interface ParsedIdsGraph {
  nodes: GraphNode[]
  edges: GraphEdge[]
  ifcVersion?: string
  metadata?: IdsMetadata
}

// Helper function to convert minOccurs/maxOccurs to cardinality
function cardinalityFromOccurs(minOccurs?: string, maxOccurs?: string): Cardinality {
  const min = minOccurs ? parseInt(minOccurs, 10) : 1
  const max = maxOccurs === "unbounded" ? Infinity : (maxOccurs ? parseInt(maxOccurs, 10) : Infinity)

  // Required: minOccurs=1, maxOccurs=unbounded
  if (min === 1 && max === Infinity) {
    return "required"
  }

  // Optional: minOccurs=0, maxOccurs=unbounded
  if (min === 0 && max === Infinity) {
    return "optional"
  }

  // Prohibited: minOccurs=0, maxOccurs=0
  if (min === 0 && max === 0) {
    return "prohibited"
  }

  // Default to required for other values
  return "required"
}

interface IdCounters {
  spec: number
  entity: number
  property: number
  attribute: number
  classification: number
  material: number
  partOf: number
  restriction: number
  edge: number
}

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: "",
  removeNSPrefix: true,
  trimValues: true,
  // Everything in IDS is text: as numbers, "42.0" and "1e3" would come out as "42" and "1000"
  parseTagValue: false,
})

export function convertIdsXmlToGraph(xml: string): ParsedIdsGraph {
  if (!xml.trim()) {
    throw new Error("IDS file is empty")
  }

  const parsed = parser.parse(xml)
  const root = parsed?.ids
  if (!root) {
    throw new Error("Invalid IDS file: missing ids root element")
  }

  const specifications = toArray(root.specifications?.specification ?? root.specification)
  if (specifications.length === 0) {
    throw new Error("IDS file contains no specifications")
  }

  // Parse IDS-level metadata from <info> block
  const metadata: IdsMetadata | undefined = root.info ? {
    title: root.info.title ?? "",
    copyright: root.info.copyright,
    version: root.info.version,
    description: root.info.description,
    author: root.info.author,
    date: root.info.date,
    purpose: root.info.purpose,
    milestone: root.info.milestone,
  } : undefined

  const counters: IdCounters = {
    spec: 0,
    entity: 0,
    property: 0,
    attribute: 0,
    classification: 0,
    material: 0,
    partOf: 0,
    restriction: 0,
    edge: 0,
  }

  const nodes: GraphNode[] = []
  const edges: GraphEdge[] = []

  let fallbackIfcVersion: string | undefined

  specifications.forEach((spec: any, specIndex: number) => {
    counters.spec += 1
    const specId = `spec-${counters.spec}`

    const specOffsetY = specIndex * (DEFAULT_LAYOUT_CONFIG.verticalSpacing * 4 + DEFAULT_LAYOUT_CONFIG.groupGap)

    const specNode: GraphNode = {
      id: specId,
      type: "spec",
      position: {
        x: DEFAULT_LAYOUT_CONFIG.specPosition.x,
        y: DEFAULT_LAYOUT_CONFIG.specPosition.y + specOffsetY,
      },
      data: {
        name: spec.name || `Specification ${specIndex + 1}`,
        ifcVersion: spec.ifcVersion || "IFC4X3_ADD2",
        description: spec.description || "",
        identifier: spec.identifier,
        instructions: spec.instructions,
      },
    }

    fallbackIfcVersion = fallbackIfcVersion ?? (specNode.data.ifcVersion as string | undefined)

    nodes.push(specNode)

    const sectionBaseY = DEFAULT_LAYOUT_CONFIG.baseY + specOffsetY
    let applicabilityCount = 0
    let requirementsCount = 0

    const applicability = spec.applicability || spec.Applicability || {}
    specNode.data.applicabilityCardinality = cardinalityFromOccurs(
      applicability.minOccurs ?? applicability.minoccurs,
      applicability.maxOccurs ?? applicability.maxoccurs,
    )
    parseApplicability(applicability, {
      specId,
      nodes,
      edges,
      counters,
      baseY: sectionBaseY,
      specPosition: specNode.position,
      applicabilityCountRef: () => applicabilityCount,
      incrementApplicability: () => { applicabilityCount += 1 },
    })

    const requirements = spec.requirements || spec.Requirements
    if (requirements) {
      if (requirements.description) specNode.data.requirementsDescription = requirements.description
      parseRequirements(requirements, {
        specId,
        nodes,
        edges,
        counters,
        baseY: sectionBaseY,
        specPosition: specNode.position,
        applicabilityCountRef: () => applicabilityCount,
        requirementsCountRef: () => requirementsCount,
        incrementRequirements: () => { requirementsCount += 1 },
      })
    }
  })

  return {
    nodes,
    edges,
    ifcVersion: fallbackIfcVersion,
    metadata,
  }
}

interface SectionContext {
  specId: string
  nodes: GraphNode[]
  edges: GraphEdge[]
  counters: IdCounters
  baseY: number
  specPosition: { x: number; y: number }
  applicabilityCountRef: () => number
}

interface ApplicabilityContext extends SectionContext {
  incrementApplicability: () => void
}

interface RequirementsContext extends SectionContext {
  requirementsCountRef: () => number
  incrementRequirements: () => void
}

type SectionName = "applicability" | "requirements"

function parseApplicability(applicability: any, ctx: ApplicabilityContext) {
  parseFacets(applicability, ctx, "applicability")
}

function parseRequirements(requirements: any, ctx: RequirementsContext) {
  parseFacets(requirements, ctx, "requirements")
}

function parseFacets(section: any, ctx: ApplicabilityContext | RequirementsContext, targetHandle: SectionName) {
  toArray(section.entity).forEach(entity => createEntityFacet(entity, ctx, targetHandle))

  toArray<any>(section.property).forEach(property => {
    createFacetWithOptionalRestriction({
      ctx,
      targetHandle,
      type: "property",
      data: {
        ...parseFields({ propertySet: property?.propertySet, baseName: property?.baseName }),
        dataType: extractDataType(property),
        ...parseRequirementAttributes(property),
      },
      valueNode: property?.value,
    })
  })

  toArray<any>(section.attribute).forEach(attribute => {
    createFacetWithOptionalRestriction({
      ctx,
      targetHandle,
      type: "attribute",
      data: { ...parseFields({ name: attribute?.name }), ...parseRequirementAttributes(attribute) },
      valueNode: attribute?.value,
    })
  })

  toArray<any>(section.classification).forEach(classification => {
    createFacetWithOptionalRestriction({
      ctx,
      targetHandle,
      type: "classification",
      data: {
        ...parseFields({ system: isAnyText(classification?.system) ? undefined : classification?.system }),
        ...parseRequirementAttributes(classification),
      },
      valueNode: classification?.value,
    })
  })

  toArray<any>(section.material).forEach(material => {
    createFacetWithOptionalRestriction({
      ctx,
      targetHandle,
      type: "material",
      data: { value: "", ...parseRequirementAttributes(material) },
      valueNode: material?.value,
    })
  })

  toArray<any>(section.partOf).forEach(partOf => {
    const { entity, predefinedType, fieldRestrictions } = parseFields({
      entity: partOf?.entity?.name,
      predefinedType: partOf?.entity?.predefinedType,
    })
    const entityRestriction = fieldRestrictions?.entity
    if (entityRestriction?.values) entityRestriction.values = entityRestriction.values.map(name => name.toUpperCase())

    createFacetWithOptionalRestriction({
      ctx,
      targetHandle,
      type: "partOf",
      data: {
        entity: String(entity).toUpperCase(),
        predefinedType,
        relation: partOf?.relation || "",
        ...parseRequirementAttributes(partOf),
        ...(fieldRestrictions && { fieldRestrictions }),
      },
    })
  })
}

/** The XML attributes that requirement facets carry, where present. */
function parseRequirementAttributes(facet: any): Record<string, unknown> {
  return {
    ...(facet?.cardinality && { cardinality: facet.cardinality as Cardinality }),
    ...(facet?.uri && { uri: facet.uri }),
    ...(facet?.instructions && { instructions: facet.instructions }),
  }
}

/** Fields that hold one exact text or a restriction. A restricted field has an empty plain text. */
function parseFields<Field extends string>(fields: Record<Field, any>): Record<Field, string> & { fieldRestrictions?: FieldRestrictions } {
  const texts: Record<string, string> = {}
  const fieldRestrictions: FieldRestrictions = {}
  for (const [field, node] of Object.entries(fields)) {
    const { simpleValue, restriction } = parseValueNode(node)
    texts[field] = restriction ? "" : simpleValue ?? ""
    if (restriction) fieldRestrictions[field] = restriction
  }
  return {
    ...texts,
    ...(Object.keys(fieldRestrictions).length > 0 && { fieldRestrictions }),
  } as Record<Field, string> & { fieldRestrictions?: FieldRestrictions }
}

/** The lone ".+" pattern that stands for "any classification system" on export. */
function isAnyText(node: any): boolean {
  const { restriction } = parseValueNode(node)
  return restriction?.pattern === ".+" && !restriction.alternativePatterns && !restriction.additional
}

function createEntityFacet(
  entity: any,
  ctx: ApplicabilityContext | RequirementsContext,
  targetHandle: SectionName,
) {
  const { simpleValue, restriction } = parseValueNode(entity?.name)
  const isList = restriction?.restrictionType === "enumeration" && !restriction.additional
  const names = (isList ? restriction?.values ?? [] : [simpleValue ?? ""]).map(name => name.toUpperCase())

  createFacetWithOptionalRestriction({
    ctx,
    targetHandle,
    type: "entity",
    data: {
      name: names[0],
      ...(names.length > 1 && { alternativeNames: names.slice(1) }),
      ...parseFields({ predefinedType: entity?.predefinedType }),
      ...parseRequirementAttributes(entity),
    },
    // A list lives on the entity itself; patterns and the like get a restriction node
    valueNode: restriction && !isList ? entity.name : undefined,
  })
}

interface FacetCreationInput {
  ctx: ApplicabilityContext | RequirementsContext
  targetHandle: SectionName
  type: GraphNode["type"]
  data: Record<string, unknown>
  valueNode?: any
}

function createFacetWithOptionalRestriction(input: FacetCreationInput) {
  const {
    ctx,
    targetHandle,
    type,
    data,
    valueNode,
  } = input

  const position = calculateNodePosition(
    type,
    targetHandle,
    ctx.nodes,
    ctx.edges,
    ctx.specId,
    getLayoutConfig(ctx)
  )

  const nodeId = createNodeId(ctx.counters, type as keyof IdCounters & string)
  const node: GraphNode = {
    id: nodeId,
    type,
    position,
    data: {
      ...data,
    },
  }

  ctx.nodes.push(node)

  const valueExtraction = parseValueNode(valueNode)
  if (valueExtraction.simpleValue !== undefined && valueExtraction.simpleValue !== "") {
    ; (node.data as any).value = valueExtraction.simpleValue
  }

  if (valueExtraction.restriction) {
    if ('value' in node.data) {
      (node.data as any).value = ""
    }
    const restrictionNodeId = createNodeId(ctx.counters, "restriction")
    const restrictionPosition = calculateRestrictionPosition(node.position, ctx.specPosition)
    const restrictionNode: GraphNode = {
      id: restrictionNodeId,
      type: "restriction",
      position: restrictionPosition,
      data: { ...valueExtraction.restriction },
    }
    ctx.nodes.push(restrictionNode)

    addSimpleEdge(ctx.edges, ctx.counters, nodeId, restrictionNodeId)
    addEdge(ctx.edges, ctx.counters, restrictionNodeId, ctx.specId, targetHandle)
  } else {
    // Only add direct facet → spec edge when there's no restriction
    // (restrictions already create facet → restriction → spec chain)
    addEdge(ctx.edges, ctx.counters, nodeId, ctx.specId, targetHandle)
  }

  if ("incrementApplicability" in ctx) {
    ctx.incrementApplicability()
  } else {
    ctx.incrementRequirements()
  }
}

function parseValueNode(node: any): { simpleValue?: string; restriction?: RestrictionNodeData } {
  if (!node) {
    return {}
  }

  if (typeof node === "string") {
    return { simpleValue: node }
  }

  if (typeof node === "number" || typeof node === "boolean") {
    return { simpleValue: String(node) }
  }

  const simple = node.simpleValue ?? node.SimpleValue
  if (simple !== undefined) {
    if (Array.isArray(simple)) {
      const values = simple
        .map(value => getSimpleValue(value))
        .filter((value): value is string => !!value)
      if (values.length > 1) {
        return {
          restriction: {
            restrictionType: "enumeration",
            values,
          },
        }
      }
      if (values.length === 1) {
        return { simpleValue: values[0] }
      }
    } else {
      const value = getSimpleValue(simple)
      if (value !== undefined) {
        return { simpleValue: value }
      }
    }
  }

  const restriction = node.restriction
    ?? node.Restriction
    ?? node['xs:restriction']
    ?? node['xs:Restriction']

  if (restriction) {
    const parsedRestriction = parseRestriction(restriction)
    if (parsedRestriction) {
      const base = getSimpleValue(restriction.base)?.trim()
      return { restriction: { ...parsedRestriction, ...(base && { base }) } }
    }
  }

  // Some IDS files use ids:value>ids:simpleValue entries without wrapper object
  const values = toArray(node)
    .map(value => getSimpleValue(value))
    .filter((value): value is string => !!value)

  if (values.length > 1) {
    return {
      restriction: {
        restrictionType: "enumeration",
        values,
      },
    }
  }

  if (values.length === 1) {
    return { simpleValue: values[0] }
  }

  return {}
}

/**
 * Read an xs:restriction. Constraints of the first type found make up the restriction,
 * any of another type go into `additional`: all of them have to hold.
 */
function parseRestriction(restriction: any): RestrictionNodeData | null {
  if (!restriction) return null

  const facet = (name: string) => {
    const capitalized = name[0].toUpperCase() + name.slice(1)
    return toArray<any>(restriction[name] ?? restriction[capitalized] ?? restriction[`xs:${name}`] ?? restriction[`xs:${capitalized}`])
      // The value is an attribute (<xs:enumeration value="A"/>), or in some files the text
      .map(entry => (entry?.value !== undefined ? String(entry.value) : getSimpleValue(entry))?.trim())
      .filter((value): value is string => !!value)
  }
  const parts: RestrictionNodeData[] = []

  const values = [...new Set(facet("enumeration"))]
  if (values.length > 0) parts.push({ restrictionType: "enumeration", values })

  const [pattern, ...alternativePatterns] = facet("pattern")
  if (pattern) {
    parts.push({ restrictionType: "pattern", pattern, ...(alternativePatterns.length > 0 && { alternativePatterns }) })
  }

  const [minInclusive] = facet("minInclusive")
  const [minExclusive] = facet("minExclusive")
  const [maxInclusive] = facet("maxInclusive")
  const [maxExclusive] = facet("maxExclusive")
  const minValue = minInclusive ?? minExclusive
  const maxValue = maxInclusive ?? maxExclusive
  if (minValue || maxValue) {
    parts.push({
      restrictionType: "bounds",
      minValue,
      maxValue,
      ...(!minInclusive && minExclusive && { minExclusive: true }),
      ...(!maxInclusive && maxExclusive && { maxExclusive: true }),
    })
  }

  const [length] = facet("length")
  const minLength = length ?? facet("minLength")[0]
  const maxLength = length ?? facet("maxLength")[0]
  if (minLength || maxLength) parts.push({ restrictionType: "length", minLength, maxLength })

  const [first, ...additional] = parts
  return first ? { ...first, ...(additional.length > 0 && { additional }) } : null
}

function getLayoutConfig(ctx: ApplicabilityContext | RequirementsContext): LayoutConfig {
  return {
    ...DEFAULT_LAYOUT_CONFIG,
    specPosition: ctx.specPosition,
    baseX: DEFAULT_LAYOUT_CONFIG.baseX,
    baseY: ctx.baseY,
  }
}

function extractDataType(property: any): string | undefined {
  const dataType = getSimpleValue(property?.dataType)
    || getSimpleValue(property?.datatype)

  if (dataType) {
    return dataType.toUpperCase()
  }

  // Return undefined if no dataType is explicitly specified - leaving it empty is valid per IDS spec
  // Do NOT infer dataType from restrictions - users should specify it explicitly if needed
  return undefined
}

function calculateRestrictionPosition(facetPosition: { x: number; y: number }, specPosition: { x: number; y: number }) {
  return {
    x: (facetPosition.x + specPosition.x) / 2,
    y: facetPosition.y,
  }
}

function createNodeId(counters: IdCounters, type: keyof IdCounters & string): string {
  counters[type] += 1
  return `${type}-${counters[type]}`
}

function addEdge(edges: GraphEdge[], counters: IdCounters, source: string, target: string, targetHandle: "applicability" | "requirements") {
  counters.edge += 1
  edges.push({
    id: `edge-${counters.edge}`,
    source,
    target,
    targetHandle,
  })
}

function addSimpleEdge(edges: GraphEdge[], counters: IdCounters, source: string, target: string) {
  counters.edge += 1
  edges.push({
    id: `edge-${counters.edge}`,
    source,
    target,
  })
}

function toArray<T>(value: T | T[] | undefined | null): T[] {
  if (value === undefined || value === null) return []
  return Array.isArray(value) ? value : [value]
}

function getSimpleValue(node: any): string | undefined {
  if (node === undefined || node === null) {
    return undefined
  }

  if (typeof node === "string") {
    return node
  }

  if (typeof node === "number" || typeof node === "boolean") {
    return String(node)
  }

  if (Array.isArray(node)) {
    const first = node.find(value => value !== undefined && value !== null)
    return first !== undefined ? getSimpleValue(first) : undefined
  }

  if (typeof node === "object") {
    if (node.simpleValue !== undefined) {
      return getSimpleValue(node.simpleValue)
    }
    if (node.value !== undefined && (typeof node.value === "string" || typeof node.value === "number" || typeof node.value === "boolean")) {
      return String(node.value)
    }
    if (node.text !== undefined) {
      return getSimpleValue(node.text)
    }
  }

  return undefined
}
