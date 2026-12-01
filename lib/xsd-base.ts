import simpleTypesIfc2x3 from "./generated/ifc-schema/simple-types-ifc2x3.json"
import simpleTypesIfc4x3 from "./generated/ifc-schema/simple-types-ifc4x3_add2.json"

// XSD restriction base per IFC data type (IFCINTEGER -> xs:integer, measures -> xs:double),
// bundled for the synchronous IDS exporter; ifc-schema.ts loads the same files lazily.
// Bases agree across schema versions, and IFC4's only extra type, IFCVALUE, has no base.
const XSD_BASE_BY_DATA_TYPE = new Map(
  [...simpleTypesIfc2x3, ...simpleTypesIfc4x3]
    .filter(type => type.baseType)
    .map(type => [type.name, type.baseType]),
)

export function xsdBaseFor(dataType: string): string | undefined {
  return XSD_BASE_BY_DATA_TYPE.get(dataType.toUpperCase())
}
