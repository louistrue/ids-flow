export interface GraphNode {
  id: string
  type: string
  position: { x: number; y: number }
  data: NodeData
}

export type NodeData = Record<string, unknown> & (
  | SpecificationNodeData
  | EntityNodeData
  | PropertyNodeData
  | AttributeNodeData
  | ClassificationNodeData
  | MaterialNodeData
  | PartOfNodeData
  | RestrictionNodeData
)

/** Restrictions on facet fields other than the value, by field name (see field-restrictions.ts). */
type FieldRestrictionData = { fieldRestrictions?: Partial<Record<string, RestrictionNodeData>> }

// Cardinality values for IDS specifications and requirements
export type Cardinality = "required" | "optional" | "prohibited"

// IDS file-level metadata (separate from specification-level data)
export interface IdsMetadata {
  title: string          // Required - overall IDS title
  copyright?: string     // Copyright information
  version?: string       // IDS version identifier
  description?: string   // IDS file description
  author?: string        // Email format
  date?: string          // ISO date format
  purpose?: string       // Purpose of this IDS
  milestone?: string     // Project milestone
  fileName?: string      // The file it came from, shown in the editor and not exported
}

export interface SpecificationNodeData {
  name: string
  ifcVersion: string
  description: string
  identifier?: string    // Unique identifier for this specification
  instructions?: string  // Instructions for this specification
  hasEmptyApplicability?: boolean  // True if applicability exists but has no facets (wildcard pattern)
  applicabilityMinOccurs?: string  // Preserve minOccurs from empty applicability (deprecated - use applicabilityCardinality)
  applicabilityMaxOccurs?: string  // Preserve maxOccurs from empty applicability (deprecated - use applicabilityCardinality)
  applicabilityCardinality?: Cardinality  // Cardinality for applicability section, exported as minOccurs/maxOccurs
  requirementsDescription?: string  // Requirements section description (optional)
}

export interface EntityNodeData extends FieldRestrictionData {
  name: string
  alternativeNames?: string[]  // Further entities the facet accepts: it matches name or any of these
  predefinedType?: string
  cardinality?: Cardinality  // Cardinality when used in requirements section
  instructions?: string      // Instructions when used in requirements section
}

export interface PropertyNodeData extends FieldRestrictionData {
  propertySet: string
  baseName: string
  dataType?: string  // Optional - valid per IDS spec to omit dataType
  value?: string
  cardinality?: Cardinality  // Cardinality for requirement facets (not used in applicability)
  uri?: string  // URI attribute for requirement properties (optional)
  instructions?: string  // Instructions attribute for requirement properties (optional)
}

export interface AttributeNodeData extends FieldRestrictionData {
  name: string
  value?: string
  cardinality?: Cardinality  // Cardinality for requirement facets (not used in applicability)
  instructions?: string  // Instructions attribute for requirement attributes (optional)
}

export interface ClassificationNodeData extends FieldRestrictionData {
  system: string
  value?: string
  uri?: string
  cardinality?: Cardinality  // Cardinality for requirement facets (not used in applicability)
  instructions?: string  // Instructions attribute for requirement classifications (optional)
}

export interface MaterialNodeData {
  value?: string  // Optional - empty value means "match any material" (XSD-valid omission of <value>)
  uri?: string
  cardinality?: Cardinality  // Cardinality for requirement facets (not used in applicability)
  instructions?: string  // Instructions attribute for requirement materials (optional)
}

export interface PartOfNodeData extends FieldRestrictionData {
  entity: string
  predefinedType?: string
  relation?: string
  cardinality?: Cardinality  // Cardinality for requirement facets (not used in applicability)
  instructions?: string  // Instructions attribute for requirement partOf (optional)
}

export interface RestrictionNodeData {
  restrictionType: "enumeration" | "pattern" | "bounds" | "length"
  base?: string  // xs:restriction base from an imported IDS, kept for re-export
  values?: string[]
  pattern?: string
  alternativePatterns?: string[]  // Further patterns: a text matches if it matches any of them
  minValue?: string
  maxValue?: string
  minExclusive?: boolean  // The value has to be above minValue, not equal to it
  maxExclusive?: boolean  // The value has to be below maxValue, not equal to it
  minLength?: string
  maxLength?: string
  additional?: RestrictionNodeData[]  // Constraints of another type that must hold as well
}

export interface GraphEdge {
  id: string
  source: string
  target: string
  targetHandle?: string
}
