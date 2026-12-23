import { create } from "xmlbuilder2"
import type { GraphNode, GraphEdge, Cardinality, IdsMetadata, RestrictionNodeData } from "./graph-types"
import { xsdBaseFor } from "./xsd-base"
import { getFieldRestriction, getPatterns } from "./field-restrictions"
import { getSectionFacets, mergeEntityFacets, type EntityFacet, type SectionFacet } from "./spec-facets"

export interface ConvertOptions {
  pretty?: boolean
  metadata?: IdsMetadata  // IDS file-level metadata
  author?: string         // Deprecated - use metadata.author
  date?: string           // Deprecated - use metadata.date
}

// Helper function to convert cardinality to minOccurs/maxOccurs
function occursFromCardinality(cardinality?: Cardinality): { minOccurs?: string; maxOccurs?: string } {
  if (!cardinality || cardinality === "required") {
    return { minOccurs: "1", maxOccurs: "unbounded" }
  }

  if (cardinality === "optional") {
    return { minOccurs: "0", maxOccurs: "unbounded" }
  }

  if (cardinality === "prohibited") {
    return { minOccurs: "0", maxOccurs: "0" }
  }

  // Default to required
  return { minOccurs: "1", maxOccurs: "unbounded" }
}

export function convertGraphToIdsXml(
  nodes: GraphNode[],
  edges: GraphEdge[],
  options: ConvertOptions = {}
): string {
  if (!nodes || nodes.length === 0) {
    throw new Error("No nodes provided for conversion")
  }

  // Find all specification nodes
  const specNodes = nodes.filter(node => node.type === 'spec')
  if (specNodes.length === 0) {
    throw new Error("No specification nodes found")
  }

  // Create root XML element
  const root = create({ version: "1.0", encoding: "UTF-8" }).ele("ids:ids", {
    "xmlns:ids": "http://standards.buildingsmart.org/IDS",
    "xmlns:xs": "http://www.w3.org/2001/XMLSchema",
    "xmlns:xsi": "http://www.w3.org/2001/XMLSchema-instance",
    "xsi:schemaLocation": "http://standards.buildingsmart.org/IDS http://standards.buildingsmart.org/IDS/1.0/ids.xsd",
  })

  // Build info section from metadata or fallback to first spec node
  const firstSpec = specNodes[0]
  buildIdsInfo(root, options, firstSpec)

  // Build specifications section
  const specs = root.ele("ids:specifications")

  for (const specNode of specNodes) {
    buildSpecification(
      specs,
      specNode,
      getSectionFacets(nodes, edges, specNode.id, "applicability"),
      getSectionFacets(nodes, edges, specNode.id, "requirements"),
    )
  }

  return root.end({ prettyPrint: options.pretty ?? true })
}

function buildIdsInfo(root: any, options: ConvertOptions, fallbackSpec: GraphNode) {
  const info = root.ele("ids:info")
  const metadata = options.metadata
  const specData = fallbackSpec.data as any

  // Title (required) - use metadata, then spec name, then default
  const title = metadata ? metadata.title : specData.name || "Untitled IDS"
  info.ele("ids:title").txt(title)

  // Optional metadata fields
  if (metadata?.copyright) {
    info.ele("ids:copyright").txt(metadata.copyright)
  }

  if (metadata?.version) {
    info.ele("ids:version").txt(metadata.version)
  }

  const description = metadata ? metadata.description : specData.description
  if (description) {
    info.ele("ids:description").txt(description)
  }

  // Author (optional - only include if provided, must be valid email format per XSD pattern: [^@]+@[^\.]+\..+)
  const author = metadata?.author || options.author
  if (author) {
    const cleanAuthor = author.replace(/\s+/g, '').toLowerCase()
    // Ensure valid email format - if no @, add @idsedit.com; if invalid format, skip
    let authorEmail: string
    if (cleanAuthor.includes('@')) {
      // Validate email pattern: [^@]+@[^\.]+\..+
      const emailPattern = /^[^@]+@[^\.]+\..+$/
      if (emailPattern.test(cleanAuthor)) {
        authorEmail = cleanAuthor
        info.ele("ids:author").txt(authorEmail)
      }
      // If invalid format, skip author element (optional field)
    } else {
      // No @ found, append @idsedit.com
      authorEmail = `${cleanAuthor}@idsedit.com`
      info.ele("ids:author").txt(authorEmail)
    }
  }

  // Date (optional - only include if provided)
  const date = metadata?.date || options.date
  if (date) {
    info.ele("ids:date").txt(date)
  }

  // Purpose and milestone
  if (metadata?.purpose) {
    info.ele("ids:purpose").txt(metadata.purpose)
  }

  if (metadata?.milestone) {
    info.ele("ids:milestone").txt(metadata.milestone)
  }
}

function buildSpecification(
  parent: any,
  specNode: GraphNode,
  applicabilityFacets: SectionFacet[],
  requirementFacets: SectionFacet[],
) {
  const specData = specNode.data as any

  // Build specification attributes
  const specAttrs: any = {
    name: specData.name || "Generated Specification",
    ifcVersion: specData.ifcVersion || "IFC4X3_ADD2",
  }

  // Optional attributes
  if (specData.description) {
    specAttrs.description = specData.description
  }
  if (specData.identifier) {
    specAttrs.identifier = specData.identifier
  }
  if (specData.instructions) {
    specAttrs.instructions = specData.instructions
  }

  const spec = parent.ele("ids:specification", specAttrs)

  // Applicability is required by the XSD. Without facets it matches every element.
  const appl = spec.ele("ids:applicability", applicabilityOccurs(specData))

  const applicabilityEntities = mergeEntityFacets(applicabilityFacets)
  if (applicabilityEntities.length > 1) {
    throw new Error(
      `Specification "${specAttrs.name}" combines entities in its applicability that do not fit into one IDS entity facet. ${ENTITY_CONFLICT_HINT}`
    )
  }
  applicabilityEntities.forEach(entity => buildEntityFacet(entity, appl))

  // XSD order after entity: partOf, classification, attribute, property, material
  for (const type of ["partOf", "classification", "attribute", "property", "material"]) {
    for (const { facet, restriction } of applicabilityFacets) {
      if (facet.type === type) buildFacet(facet, restriction, appl)
    }
  }

  // Build requirements section
  const reqsAttrs: any = {}
  if (specData.requirementsDescription) {
    reqsAttrs.description = specData.requirementsDescription
  }
  const reqs = spec.ele("ids:requirements", reqsAttrs)

  mergeEntityFacets(requirementFacets).forEach(entity => buildEntityFacet(entity, reqs, true))
  for (const { facet, restriction } of requirementFacets) {
    buildFacet(facet, restriction, reqs, (facet.data as any).cardinality || "required")
  }
}

export const ENTITY_CONFLICT_HINT =
  "Entities with different predefined types, or with a pattern, need a specification each."

function applicabilityOccurs(specData: any): { minOccurs?: string; maxOccurs?: string } {
  // Canvases saved before applicabilityCardinality existed
  if (!specData.applicabilityCardinality && (specData.applicabilityMinOccurs || specData.applicabilityMaxOccurs)) {
    return {
      ...(specData.applicabilityMinOccurs && { minOccurs: specData.applicabilityMinOccurs }),
      ...(specData.applicabilityMaxOccurs && { maxOccurs: specData.applicabilityMaxOccurs }),
    }
  }
  return occursFromCardinality(specData.applicabilityCardinality)
}

/** Any facet but entity. Applicability facets have no cardinality, uri or instructions in the XSD. */
function buildFacet(node: GraphNode, restriction: GraphNode | undefined, parent: any, cardinality?: string) {
  switch (node.type) {
    case 'property':
      return buildPropertyFacet(node, restriction, parent, cardinality)
    case 'attribute':
      return buildAttributeFacet(node, restriction, parent, cardinality)
    case 'classification':
      return buildClassificationFacet(node, restriction, parent, cardinality)
    case 'material':
      return buildMaterialFacet(node, restriction, parent, cardinality)
    case 'partOf':
      return buildPartOfFacet(node, restriction, parent, cardinality)
  }
}

// Helper function to create ids:simpleValue elements
function idsSimple(parent: any, tag: string, text: string) {
  parent.ele(tag).ele("ids:simpleValue").txt(text)
}

/** A field that holds one exact text or a restriction. */
function buildField(parent: any, tag: string, data: any, field: string, text: string) {
  const restriction = getFieldRestriction(data, field)
  if (restriction) buildRestriction(parent.ele(tag), restriction)
  else idsSimple(parent, tag, text)
}

/** The attributes only requirement facets may carry. */
function requirementAttrs(data: any, cardinality?: string, withUri = false): Record<string, string> {
  if (!cardinality) return {}
  return {
    cardinality,
    ...(withUri && data.uri && { uri: data.uri }),
    ...(data.instructions && { instructions: data.instructions }),
  }
}

/** The optional ids:value of a facet: the attached restriction, else the plain value. */
function buildValue(parent: any, data: any, restriction?: GraphNode, dataType?: string) {
  if (restriction) {
    buildRestriction(parent.ele("ids:value"), restriction.data as RestrictionNodeData, dataType)
  } else if (data.value) {
    idsSimple(parent, "ids:value", data.value)
  }
}

// Facet converter functions
function buildEntityFacet(facet: EntityFacet, parent: any, inRequirements = false) {
  const instructions = inRequirements ? facet.instructions.join("; ") : ""
  const entity = parent.ele("ids:entity", instructions ? { instructions } : {})

  if (facet.nameRestriction) {
    buildRestriction(entity.ele("ids:name"), facet.nameRestriction.data as RestrictionNodeData)
  } else if (facet.names.length > 1) {
    const restriction = entity.ele("ids:name").ele("xs:restriction", { base: "xs:string" })
    facet.names.forEach(value => restriction.ele("xs:enumeration", { value }))
  } else {
    idsSimple(entity, "ids:name", facet.names[0] ?? "")
  }

  if (facet.predefinedTypeRestriction) {
    buildRestriction(entity.ele("ids:predefinedType"), facet.predefinedTypeRestriction)
  } else if (facet.predefinedType) {
    idsSimple(entity, "ids:predefinedType", facet.predefinedType)
  }
}

function buildPropertyFacet(node: GraphNode, restriction: GraphNode | undefined, parent: any, cardinality?: string) {
  const data = node.data as any
  const prop = parent.ele("ids:property", {
    // The XSD leaves dataType optional; validation asks for it when there is a value
    ...(data.dataType && { dataType: data.dataType }),
    ...requirementAttrs(data, cardinality, true),
  })
  buildField(prop, "ids:propertySet", data, "propertySet", data.propertySet)
  buildField(prop, "ids:baseName", data, "baseName", data.baseName)
  buildValue(prop, data, restriction, data.dataType)
}

function buildAttributeFacet(node: GraphNode, restriction: GraphNode | undefined, parent: any, cardinality?: string) {
  const data = node.data as any
  const attr = parent.ele("ids:attribute", requirementAttrs(data, cardinality))
  buildField(attr, "ids:name", data, "name", data.name)
  buildValue(attr, data, restriction)
}

function buildClassificationFacet(node: GraphNode, restriction: GraphNode | undefined, parent: any, cardinality?: string) {
  const data = node.data as any
  const cls = parent.ele("ids:classification", requirementAttrs(data, cardinality, true))

  // Per IDS XSD schema, 'value' must come before 'system'
  buildValue(cls, data, restriction)

  // The system element is XSD-required (minOccurs="1"), so we can't omit it
  // when the user wants "match any classification". Emit a pattern restriction
  // that matches any non-empty string — this is unambiguously "any system"
  // (an empty <simpleValue/> would be a literal empty-string match).
  if (data.system || getFieldRestriction(data, "system")) {
    buildField(cls, "ids:system", data, "system", data.system)
  } else {
    const sysEl = cls.ele("ids:system")
    const sysRestriction = sysEl.ele("xs:restriction", { base: "xs:string" })
    sysRestriction.ele("xs:pattern", { value: ".+" })
  }
}

function buildMaterialFacet(node: GraphNode, restriction: GraphNode | undefined, parent: any, cardinality?: string) {
  const data = node.data as any
  buildValue(parent.ele("ids:material", requirementAttrs(data, cardinality, true)), data, restriction)
}

// The XSD knows the two relations around openings only as a pair.
const OPENING_RELATIONS = "IFCRELVOIDSELEMENT IFCRELFILLSELEMENT"

function buildPartOfFacet(node: GraphNode, restriction: GraphNode | undefined, parent: any, cardinality?: string) {
  const data = node.data as any
  const relation = OPENING_RELATIONS.split(" ").includes(data.relation) ? OPENING_RELATIONS : data.relation
  const partOf = parent.ele("ids:partOf", {
    ...(relation && { relation }),
    ...requirementAttrs(data, cardinality),
  })
  const entity = partOf.ele("ids:entity")
  if (restriction) buildRestriction(entity.ele("ids:name"), restriction.data as RestrictionNodeData)
  else buildField(entity, "ids:name", data, "entity", (data.entity ?? "").toUpperCase())
  if (data.predefinedType || getFieldRestriction(data, "predefinedType")) {
    buildField(entity, "ids:predefinedType", data, "predefinedType", data.predefinedType)
  }
}

// The non-string XSD bases a restriction may carry, all numeric, with their lexical forms.
// Any other base falls back to xs:string, which every literal satisfies: dates, and
// xs:boolean, which takes no enumeration or bounds facet.
const NUMERIC_LEXICAL = new Map<string, RegExp>([
  ["xs:integer", /^[+-]?\d+$/],
  ["xs:double", /^([+-]?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?|-?INF|NaN)$/],
  ["xs:decimal", /^[+-]?(\d+(\.\d*)?|\.\d+)$/],
])

// xs:double literal as a number, with INF spelled the XSD way and NaN sorted with INF.
function xsdNumber(literal: string): number {
  const n = Number(literal.trim().replace(/^(-?)INF$/, "$1Infinity"))
  return Number.isNaN(n) ? Infinity : n
}

// A known data type decides the base, so an IFCINTEGER value list exports as xs:integer
// and an IFCLABEL one as xs:string. Without one, the imported base is kept, and bounds
// fall back to xs:double. A base is used only if every literal is valid under it;
// otherwise xs:string.
// Patterns alone and lengths only make sense on strings.
function restrictionBase(data: RestrictionNodeData, dataType?: string): string {
  const parts = [data, ...(data.additional ?? [])]
  const hasBounds = parts.some(part => part.restrictionType === "bounds")
  const comparesValues = hasBounds || parts.some(part => part.restrictionType === "enumeration")
  if (!comparesValues || parts.some(part => part.restrictionType === "length")) return "xs:string"
  const literals = parts.flatMap(part => part.restrictionType === "bounds"
    ? [part.minValue, part.maxValue].filter((v): v is string => !!v)
    : part.restrictionType === "enumeration" ? part.values ?? [] : [])
  const typed = dataType ? xsdBaseFor(dataType) : undefined
  const candidates = typed ? [typed] : [data.base, hasBounds ? "xs:double" : undefined]
  const fits = (base?: string) => {
    const pattern = base ? NUMERIC_LEXICAL.get(base) : undefined
    return !!pattern && literals.every(v => pattern.test(v.trim()))
  }
  return candidates.find(fits) || "xs:string"
}

/** Add the xs:restriction to an ids:value, ids:name or another element of type idsValue. */
function buildRestriction(parent: any, data: RestrictionNodeData, dataType?: string) {
  const base = restrictionBase(data, dataType)
  const r = parent.ele("xs:restriction", { base })
  for (const part of [data, ...(data.additional ?? [])]) buildConstraints(r, part, base)
}

function buildConstraints(r: any, data: RestrictionNodeData, base: string) {
  switch (data.restrictionType) {
    case "enumeration":
      if (data.values && data.values.length > 0) {
        // Sort for consistent output
        const sortedValues = [...data.values].sort(NUMERIC_LEXICAL.has(base) ? (a, b) => xsdNumber(a) - xsdNumber(b) || (a < b ? -1 : a > b ? 1 : 0) : undefined)
        sortedValues.forEach((v: string) => {
          r.ele("xs:enumeration", { value: String(v) })
        })
      }
      break
    case "pattern":
      getPatterns(data).forEach(value => r.ele("xs:pattern", { value }))
      break
    case "bounds":
      if (data.minValue) {
        r.ele(data.minExclusive ? "xs:minExclusive" : "xs:minInclusive", { value: data.minValue })
      }
      if (data.maxValue) {
        r.ele(data.maxExclusive ? "xs:maxExclusive" : "xs:maxInclusive", { value: data.maxValue })
      }
      break
    case "length":
      if (data.minLength && data.minLength === data.maxLength) {
        r.ele("xs:length", { value: data.minLength })
        break
      }
      if (data.minLength) {
        r.ele("xs:minLength", { value: data.minLength })
      }
      if (data.maxLength) {
        r.ele("xs:maxLength", { value: data.maxLength })
      }
      break
  }
}
