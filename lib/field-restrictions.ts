import type { GraphNode, RestrictionNodeData } from "./graph-types"

/**
 * The facet fields that take one exact text or a restriction, next to the facet's value.
 * The restriction of the value itself is a node of its own on the canvas; the ones here
 * live in `data.fieldRestrictions` and replace the plain text of the field.
 */
export const RESTRICTABLE_FIELDS = {
  entity: { predefinedType: "Predefined type" },
  property: { propertySet: "Property set", baseName: "Base name" },
  attribute: { name: "Attribute name" },
  classification: { system: "Classification system" },
  partOf: { entity: "Entity", predefinedType: "Predefined type" },
} as const satisfies Record<string, Record<string, string>>

export type FieldRestrictions = Partial<Record<string, RestrictionNodeData>>

type FacetData = { fieldRestrictions?: FieldRestrictions } & Record<string, unknown>

export function getFieldRestriction(data: object, field: string): RestrictionNodeData | undefined {
  return (data as FacetData).fieldRestrictions?.[field]
}

/** The data update that sets, replaces or (without a restriction) removes one field's restriction. */
export function withFieldRestriction(data: object, field: string, restriction?: RestrictionNodeData): { fieldRestrictions?: FieldRestrictions } {
  const { [field]: _replaced, ...others } = (data as FacetData).fieldRestrictions ?? {}
  const next = restriction ? { ...others, [field]: restriction } : others
  return { fieldRestrictions: Object.keys(next).length > 0 ? next : undefined }
}

/** Every pattern of a restriction. A text has to match one of them. */
export function getPatterns(restriction: RestrictionNodeData): string[] {
  return [restriction.pattern, ...(restriction.alternativePatterns ?? [])].filter((pattern): pattern is string => !!pattern)
}

/** Whether the restriction allows anything because nothing has been filled in. */
export function isEmptyRestriction(restriction: RestrictionNodeData): boolean {
  switch (restriction.restrictionType) {
    case "enumeration":
      return !restriction.values?.length
    case "pattern":
      return getPatterns(restriction).length === 0
    case "bounds":
      return !restriction.minValue && !restriction.maxValue
    case "length":
      return !restriction.minLength && !restriction.maxLength
    default:
      return true
  }
}

function describePart(restriction: RestrictionNodeData): string {
  if (isEmptyRestriction(restriction)) return "nothing set"
  const { minValue, maxValue, minLength, maxLength } = restriction
  switch (restriction.restrictionType) {
    case "enumeration":
      return restriction.values!.join(" or ")
    case "pattern":
      return `like ${getPatterns(restriction).join(" or ")}`
    case "bounds":
      return [
        minValue && `${restriction.minExclusive ? ">" : "≥"} ${minValue}`,
        maxValue && `${restriction.maxExclusive ? "<" : "≤"} ${maxValue}`,
      ].filter(Boolean).join(" and ")
    default:
      if (minLength && minLength === maxLength) return `${minLength} characters`
      if (minLength && maxLength) return `${minLength} to ${maxLength} characters`
      return minLength ? `at least ${minLength} characters` : `at most ${maxLength} characters`
  }
}

/** A restriction in a few words, e.g. "DOOR or GATE", "like Foo_.*", "> 0 and ≤ 10". */
export function describeRestriction(restriction: RestrictionNodeData): string {
  return [restriction, ...(restriction.additional ?? [])].map(describePart).join(", and ")
}

/** Equal for two restrictions that allow the same texts, however they were entered. */
export function restrictionKey(restriction: RestrictionNodeData): string {
  return JSON.stringify([restriction, ...(restriction.additional ?? [])].map(part => {
    const { restrictionType: type, values = [], minLength, maxLength, minValue, maxValue, minExclusive, maxExclusive } = part
    switch (type) {
      case "enumeration": return [type, ...[...values].sort()]
      case "pattern": return [type, ...getPatterns(part).sort()]
      case "bounds": return [type, minValue, !!minExclusive, maxValue, !!maxExclusive]
      default: return [type, minLength, maxLength]
    }
  }).sort())
}

/** What a field asks for: its restriction in words, or its plain text. */
export function describeField(data: object, field: string): string {
  const restriction = getFieldRestriction(data, field)
  if (restriction) return describeRestriction(restriction)
  const value = (data as Record<string, unknown>)[field]
  return typeof value === "string" ? value : ""
}

/** The fields of a facet whose restriction is still empty, with their labels. */
export function getEmptyFieldRestrictions(node: GraphNode): { field: string; label: string }[] {
  const fields: Record<string, string> = RESTRICTABLE_FIELDS[node.type as keyof typeof RESTRICTABLE_FIELDS] ?? {}
  return Object.entries(fields).flatMap(([field, label]) => {
    const restriction = getFieldRestriction(node.data, field)
    return restriction && isEmptyRestriction(restriction) ? [{ field, label }] : []
  })
}
