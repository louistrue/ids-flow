import type { EntityNodeData, GraphNode, GraphEdge } from './graph-types'
import { getEmptyFieldRestrictions, getFieldRestriction } from './field-restrictions'
import { createFacetIndex, getEntityNames, mergeEntityFacets } from './spec-facets'
import { ENTITY_CONFLICT_HINT } from './ids-xml-converter'
import { validateDataType, isPropertyDataTypeValid, getAllSimpleTypes, ensurePropertyDataTypeCache, type IFCVersion } from './ifc-schema'

// Which kind of check produced an issue, so the report can keep them separate
// (see #50). The official buildingSMART IDS Audit Tool makes the same split
// between IDS-XSD conformance and IFC-schema conformance.
//   'ids-schema':     does the file conform to the IDS schema itself
//                     (required facets/fields, structure)?
//   'ifc-audit':      are the referenced IFC types/datatypes valid for the
//                     selected IFC schema version?
//   'recommendation': non-binding tool hints (not required by either standard).
export type ValidationCategory = 'ids-schema' | 'ifc-audit' | 'recommendation'

export interface ValidationIssue {
    severity: 'error' | 'warning'
    message: string
    category: ValidationCategory
    nodeId?: string
    nodeType?: string
    // The specific data field this issue is about (e.g. 'dataType', 'baseName').
    // Lets the inspector ring the exact control that needs fixing. Omitted for
    // node-level issues that don't map to a single field.
    field?: string
}

export interface ClientValidationResult {
    isValid: boolean
    issues: ValidationIssue[]
}

/**
 * Client-side validation that runs before sending to IDS-Audit-Tool
 * This catches common issues that the audit tool might miss.
 *
 * The ifcVersion parameter is required for property data-type semantic
 * validation (e.g. LoadBearing must be IFCBOOLEAN, not IFCDATE).
 * The function ensures the property-to-datatype cache is populated before
 * checking, so it is fully self-contained, with no external initialisation needed.
 */
export async function validateGraphClientSide(
    nodes: GraphNode[],
    edges: GraphEdge[],
    ifcVersion: IFCVersion = "IFC4X3_ADD2"
): Promise<ClientValidationResult> {
    const issues: ValidationIssue[] = []

    // Check for specification nodes
    const specNodes = nodes.filter(node => node.type === 'spec')
    if (specNodes.length === 0) {
        issues.push({
            severity: 'error',
            category: 'ids-schema',
            message: 'At least one specification node is required',
        })
        return { isValid: false, issues }
    }

    // Build the property data-type cache (for template comparisons) AND the
    // simple-type caches (the per-version list of valid IDS datatypes + their
    // value categories) so that both the syntactic check (validateDataType) and
    // the semantic check (isPropertyDataTypeValid) have version-correct data.
    // These are no-ops if already populated for this version.
    await Promise.all([
        ensurePropertyDataTypeCache(ifcVersion),
        getAllSimpleTypes(ifcVersion),
    ])

    const { getSectionFacets, outgoing } = createFacetIndex(nodes, edges)
    // A restriction counts even if another node has the same ID.
    const restrictionIds = new Set(nodes.filter(node => node.type === 'restriction').map(node => node.id))
    const hasRestriction = (id: string) => outgoing.get(id)?.some(edge => restrictionIds.has(edge.target))

    // Validate each property node
    const propertyNodes = nodes.filter(node => node.type === 'property')
    for (const node of propertyNodes) {
        const data = node.data as any

        // Validate data type syntactically (is it a valid IFC type?)
        if (data.dataType) {
            const isValidDataType = validateDataType(data.dataType)
            if (!isValidDataType) {
                issues.push({
                    severity: 'error',
                    category: 'ifc-audit',
                    message: `Invalid IFC data type "${data.dataType}" in property "${data.baseName || 'unnamed'}"`,
                    nodeId: node.id,
                    nodeType: 'property',
                    field: 'dataType',
                })
            }
        }

        // The IDS manual requires a data type as soon as the value is constrained:
        // checkers need it to compare the value. The XSD alone does not enforce this.
        if (!data.dataType && (data.value || hasRestriction(node.id))) {
            issues.push({
                severity: 'error',
                category: 'ids-schema',
                message: `Property "${data.baseName || 'unnamed'}" has a value but no data type. IDS requires a data type when a value is set.`,
                nodeId: node.id,
                nodeType: 'property',
                field: 'dataType',
            })
        }

        // Compare the data type against the standard IFC pset template for this
        // property. This is a RECOMMENDATION, not an error: the IDS spec only
        // requires a valid datatype, not the template's exact one (issues
        // #48/#52). Subtype/same-category choices (e.g. IFCPOSITIVELENGTHMEASURE
        // for a template IFCLENGTHMEASURE) are treated as valid and never
        // surfaced; only a fundamentally different kind of value is hinted.
        if (data.dataType && data.baseName) {
            const validation = isPropertyDataTypeValid(data.baseName, data.dataType, data.propertySet)
            if (!validation.valid && validation.expectedTypes) {
                issues.push({
                    severity: 'warning',
                    category: 'recommendation',
                    message: `Property "${data.baseName}" is usually defined as ${validation.expectedTypes.join(' or ')} in standard IFC property sets. You used "${data.dataType}", which is a valid IDS datatype but a different kind of value, so double check that is what you want.`,
                    nodeId: node.id,
                    nodeType: 'property',
                    field: 'dataType',
                })
            }
        }

        // Check for required fields (a property facet requires both per the IDS schema)
        if (!data.propertySet && !getFieldRestriction(data, 'propertySet')) {
            issues.push({
                severity: 'warning',
                category: 'ids-schema',
                message: `Property node is missing propertySet`,
                nodeId: node.id,
                nodeType: 'property',
                field: 'propertySet',
            })
        }

        if (!data.baseName && !getFieldRestriction(data, 'baseName')) {
            issues.push({
                severity: 'warning',
                category: 'ids-schema',
                message: `Property node is missing baseName`,
                nodeId: node.id,
                nodeType: 'property',
                field: 'baseName',
            })
        }
    }

    // Validate entity nodes
    const entityNodes = nodes.filter(node => node.type === 'entity')
    for (const node of entityNodes) {
        const data = node.data as Partial<EntityNodeData>
        if (!hasRestriction(node.id) && getEntityNames(data).length === 0) {
            issues.push({
                severity: 'error',
                category: 'ids-schema',
                message: 'Entity node is missing name',
                nodeId: node.id,
                nodeType: 'entity',
                field: 'name',
            })
        }
    }

    // Applicability needs no entity, and an empty one matches every element.
    // Several entities are fine as long as they fit into one entity facet.
    // Collect requirement membership here, but report spec issues after node issues.
    const requiredIds = new Set<string>()
    const specIssues: ValidationIssue[] = []
    for (const specNode of specNodes) {
        const name = (specNode.data as any).name || 'unnamed'
        if (mergeEntityFacets(getSectionFacets(specNode.id, 'applicability')).length > 1) {
            specIssues.push({
                severity: 'error',
                category: 'ids-schema',
                message: `Specification "${name}" combines entities in its applicability that do not fit into one IDS entity facet. ${ENTITY_CONFLICT_HINT}`,
                nodeId: specNode.id,
                nodeType: 'spec',
            })
        }
        const requirements = getSectionFacets(specNode.id, 'requirements')
        for (const { facet } of requirements) requiredIds.add(facet.id)
        if (mergeEntityFacets(requirements).length > 1) {
            specIssues.push({
                severity: 'warning',
                category: 'recommendation',
                message: `Specification "${name}" requires elements to match several entity facets at once, which usually no element can. ${ENTITY_CONFLICT_HINT}`,
                nodeId: specNode.id,
                nodeType: 'spec',
            })
        }
    }

    // A restriction with nothing in it is valid XML but allows any text.
    for (const node of nodes) {
        for (const { field, label } of getEmptyFieldRestrictions(node)) {
            issues.push({
                severity: 'error',
                category: 'ids-schema',
                message: `${label} is set to a restriction without any values. Add one, or use one exact value.`,
                nodeId: node.id,
                nodeType: node.type,
                field,
            })
        }
        if (node.type === 'partOf' && (node.data as any).cardinality === 'optional' && requiredIds.has(node.id)) {
            issues.push({
                severity: 'error',
                category: 'ids-schema',
                message: 'IDS has no optional Part Of requirement. Make it required or prohibited, or remove it.',
                nodeId: node.id,
                nodeType: 'partOf',
            })
        }
    }

    // Note: an empty classification system is intentional, it means
    // "match any classification (any system)" and is emitted as an XSD-valid
    // pattern restriction `.+` by the XML converter. No warning needed.

    for (const issue of specIssues) issues.push(issue)
    const hasErrors = issues.some(issue => issue.severity === 'error')

    return {
        isValid: !hasErrors,
        issues,
    }
}

/**
 * Valid IFC data types for properties - loaded from generated schema
 * Populated lazily via loadValidDataTypes() from simple-types JSON files
 */
let VALID_IFC_DATA_TYPES: Set<string> | null = null

export async function loadValidDataTypes(version: IFCVersion): Promise<void> {
    if (VALID_IFC_DATA_TYPES) return
    try {
        const simpleTypes = await getAllSimpleTypes(version)
        VALID_IFC_DATA_TYPES = new Set(simpleTypes.map(t => t.name.toUpperCase()))
    } catch (error) {
        console.warn('Failed to load valid data types from schema:', error)
        VALID_IFC_DATA_TYPES = new Set()
    }
}

export function isValidIfcDataType(dataType: string): boolean {
    if (!VALID_IFC_DATA_TYPES) {
        // Before cache is loaded, fall back to validateDataType from ifc-schema
        return validateDataType(dataType)
    }
    return VALID_IFC_DATA_TYPES.has(dataType.toUpperCase())
}
