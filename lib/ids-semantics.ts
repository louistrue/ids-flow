import { XMLParser } from "fast-xml-parser"

/**
 * Reduce an IDS document to what it means, so that two files can be compared:
 * facet order, namespace prefixes, defaults and formatting do not count.
 * Used to check that import and export keep a file's meaning. It reads the XML
 * on its own, independent of the importer it checks.
 */
export interface IdsMeaning {
  info: Record<string, string>
  specifications: SpecificationMeaning[]
}

interface SpecificationMeaning {
  attributes: Record<string, string>
  occurs: string
  applicability: string[]
  requirements: string[]
  requirementsDescription: string
}

const FACETS = ["entity", "partOf", "classification", "attribute", "property", "material"] as const
const VALUES = ["name", "predefinedType", "propertySet", "baseName", "value", "system"]
const REPEATED = new Set<string>([...FACETS, "specification", "enumeration", "pattern"])

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: "@",
  removeNSPrefix: true,
  parseTagValue: false,
  parseAttributeValue: false,
  trimValues: false,
  isArray: name => REPEATED.has(name),
})

type Xml = Record<string, any>

const attributesOf = (node: Xml | string, defaults: Record<string, string> = {}): Record<string, string> => {
  const given: [string, string][] = typeof node === "string" ? [] : Object.entries(node)
    .filter(([key, value]) => key.startsWith("@") && !/Occurs$/.test(key) && value !== "")
    .map(([key, value]) => [key.slice(1), String(value)])
  return Object.fromEntries(
    Object.entries({ ...defaults, ...Object.fromEntries(given) }).sort(([a], [b]) => a.localeCompare(b)),
  )
}

/** An ids:simpleValue, or the constraints of an xs:restriction. */
function valueMeaning(node: Xml | string | undefined): unknown {
  if (node === undefined) return undefined
  if (typeof node === "string") return { simple: node }
  if (node.simpleValue !== undefined) {
    return { simple: typeof node.simpleValue === "object" ? node.simpleValue["#text"] ?? "" : node.simpleValue }
  }
  const restriction = node.restriction as Xml | undefined
  if (!restriction || typeof restriction === "string") return { restriction: {} }
  const constraints: [string, string[]][] = Object.entries(restriction)
    .filter(([key]) => !key.startsWith("@") && key !== "annotation" && key !== "#text")
    .map(([key, value]) => [
      key,
      [...new Set((Array.isArray(value) ? value : [value]).map(entry => String(entry["@value"] ?? "")))].sort(),
    ])
  const constraint = Object.fromEntries(constraints)
  if (constraint.minLength && String(constraint.minLength) === String(constraint.maxLength)) {
    constraints.push(["length", constraint.minLength])
    for (const name of ["minLength", "maxLength"]) constraints.splice(constraints.findIndex(([key]) => key === name), 1)
  }
  // A list of one text allows exactly that text.
  const base = String(restriction["@base"] ?? "").replace(/^.*:/, "")
  if (base === "string" && constraints.length === 1 && constraints[0][0] === "enumeration" && constraints[0][1].length === 1) {
    return { simple: constraints[0][1][0] }
  }
  return {
    base,
    restriction: Object.fromEntries(constraints.sort(([a], [b]) => a.localeCompare(b))),
  }
}

function facetMeaning(kind: string, facet: Xml | string, required: boolean): string {
  const node = typeof facet === "string" ? {} : facet
  const attributes = attributesOf(node, required && kind !== "entity" ? { cardinality: "required" } : {})
  const values: Record<string, unknown> = {}
  const source = kind === "partOf" ? { ...node, ...(node.entity?.[0] ?? {}) } : node
  for (const name of VALUES) values[name] = valueMeaning(source[name])
  return JSON.stringify({ kind, attributes, ...values })
}

const facetsOf = (section: Xml | string | undefined, required: boolean): string[] =>
  !section || typeof section === "string"
    ? []
    : FACETS.flatMap(kind => ((section[kind] ?? []) as Xml[]).map(facet => facetMeaning(kind, facet, required))).sort()

export function readIdsMeaning(xml: string): IdsMeaning {
  const root = parser.parse(xml).ids as Xml
  const info = typeof root.info === "object" ? root.info : {}
  return {
    info: Object.fromEntries(
      Object.entries(info).filter(([key]) => !/^[@#]/.test(key))
        .map(([key, value]): [string, string] => [key, String(value).trim()])
        .filter(([, value]) => value !== ""),
    ),
    specifications: ((root.specifications?.specification ?? []) as Xml[]).map(spec => {
      const applicability = typeof spec.applicability === "object" ? spec.applicability : {}
      return {
        attributes: attributesOf(spec),
        // The XSD default is 1..1; IDS reads any upper bound but 0 as unbounded.
        occurs: `${applicability["@minOccurs"] ?? "1"}..${applicability["@maxOccurs"] === "0" ? "0" : "unbounded"}`,
        applicability: facetsOf(applicability, false),
        requirements: facetsOf(spec.requirements, true),
        requirementsDescription: String(spec.requirements?.["@description"] ?? ""),
      }
    }),
  }
}

/** What differs between two IDS documents, one line per difference. Empty if they mean the same. */
export function compareIdsMeaning(before: string, after: string): string[] {
  const [a, b] = [readIdsMeaning(before), readIdsMeaning(after)]
  const differences: string[] = []
  const compare = (path: string, x: unknown, y: unknown) => {
    if (JSON.stringify(x) !== JSON.stringify(y)) {
      differences.push(`${path}: ${JSON.stringify(x)} became ${JSON.stringify(y)}`)
    }
  }
  for (const key of new Set([...Object.keys(a.info), ...Object.keys(b.info)])) {
    compare(`info.${key}`, a.info[key], b.info[key])
  }
  compare("number of specifications", a.specifications.length, b.specifications.length)
  a.specifications.forEach((spec, index) => {
    const other = b.specifications[index]
    if (!other) return
    for (const key of Object.keys(spec) as (keyof SpecificationMeaning)[]) {
      compare(`specification ${index + 1} ${key}`, spec[key], other[key])
    }
  })
  return differences
}
