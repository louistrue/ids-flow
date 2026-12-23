import { test } from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import type { GraphEdge, GraphNode, NodeData } from "./graph-types"
import { describeField, RESTRICTABLE_FIELDS, withFieldRestriction } from "./field-restrictions"
import { validateGraphClientSide } from "./ids-client-validation"
import { generateIdsReportHtml } from "./ids-report"
import { compareIdsMeaning } from "./ids-semantics"
import { convertGraphToIdsXml } from "./ids-xml-converter"
import { convertIdsXmlToGraph } from "./ids-xml-parser"
import { mergeEntityFacets } from "./spec-facets"

const fixture = readFileSync(join(__dirname, "../test-fixtures/field-restrictions.ids"), "utf8")
const reexport = (xml: string) => {
  const { nodes, edges, metadata } = convertIdsXmlToGraph(xml)
  return convertGraphToIdsXml(nodes, edges, { metadata })
}
const compact = (xml: string) => xml.replace(/>\s+</g, "><")
const spec: GraphNode = { id: "spec", type: "spec", position: { x: 0, y: 0 }, data: { name: "Spec", ifcVersion: "IFC4", description: "" } }
const facet = (type: string, data: Record<string, unknown>): GraphNode => ({ id: "facet", type, position: { x: 0, y: 0 }, data: data as NodeData })
const wire: GraphEdge[] = [{ id: "e", source: "facet", target: "spec", targetHandle: "requirements" }]
const exportFacet = (type: string, data: Record<string, unknown>) => compact(convertGraphToIdsXml([spec, facet(type, data)], wire))

test("restrictions on every field survive import and export", () => {
  assert.deepEqual(compareIdsMeaning(fixture, reexport(fixture)), [])
})

test("the comparison notices a lost restriction", () => {
  const damaged = fixture.replace('<xs:pattern value="P.*"/>', '<xs:pattern value="Q.*"/>')
  assert.notEqual(damaged, fixture)
  assert.equal(compareIdsMeaning(fixture, damaged).length, 1)
})

test("a second round trip changes nothing", () => {
  assert.equal(reexport(reexport(fixture)), reexport(fixture))
})

test("every restrictable field is read into its node", () => {
  const { nodes } = convertIdsXmlToGraph(fixture)
  for (const [type, fields] of Object.entries(RESTRICTABLE_FIELDS)) {
    const restricted = nodes.find(node => node.type === type)!
    for (const field of Object.keys(fields)) {
      assert.match(describeField(restricted.data, field), / or /, `${type}.${field}`)
      assert.equal((restricted.data as Record<string, unknown>)[field], "")
    }
  }
})

test("an edit to a kept restriction is exported", () => {
  const { nodes, edges } = convertIdsXmlToGraph(fixture)
  const edited = nodes.map(node => node.type === "property"
    ? { ...node, data: { ...node.data, ...withFieldRestriction(node.data, "propertySet", { restrictionType: "pattern", pattern: "Edited_.*" }) } }
    : node)
  const xml = convertGraphToIdsXml(edited, edges)
  assert.match(xml, /<xs:pattern value="Edited_\.\*"\/>/)
  assert.match(xml, /<xs:enumeration value="Reference"\/>/)
})

test("removing the last field restriction leaves nothing behind", () => {
  const data = withFieldRestriction({}, "name", { restrictionType: "pattern", pattern: "A" })
  assert.deepEqual(withFieldRestriction(data, "name"), { fieldRestrictions: undefined })
})

test("text that looks like a number or carries brackets is kept as written", () => {
  for (const value of ["42.0", "1.2345E3", "007", "0.0000001"]) {
    const xml = exportFacet("property", { propertySet: "Costs", baseName: "Price (EUR)", dataType: "IFCREAL", value })
    assert.ok(xml.includes("<ids:baseName><ids:simpleValue>Price (EUR)</ids:simpleValue></ids:baseName>"), xml)
    assert.ok(compact(reexport(xml)).includes(`<ids:value><ids:simpleValue>${value}</ids:simpleValue></ids:value>`), value)
  }
})

test("facets saved before field restrictions existed export unchanged", () => {
  assert.ok(exportFacet("partOf", { entity: "IfcSpace", relation: "" }).includes("<ids:entity><ids:name><ids:simpleValue>IFCSPACE</ids:simpleValue></ids:name></ids:entity>"))
  assert.ok(exportFacet("classification", { system: "" }).includes('<ids:system><xs:restriction base="xs:string"><xs:pattern value=".+"/></xs:restriction></ids:system>'))
  for (const relation of ["IFCRELVOIDSELEMENT", "IFCRELFILLSELEMENT"]) {
    assert.ok(exportFacet("partOf", { entity: "IFCWALL", relation }).includes('relation="IFCRELVOIDSELEMENT IFCRELFILLSELEMENT"'))
  }
})

test("any classification system comes back as an empty system, not as a pattern", () => {
  const { nodes } = convertIdsXmlToGraph(exportFacet("classification", { system: "" }))
  const data = nodes.find(node => node.type === "classification")!.data
  assert.equal(data.system, "")
  assert.equal(data.fieldRestrictions, undefined)
})

test("entities merge into one facet only if their predefined type restrictions are equal", () => {
  const entity = (name: string, pattern: string) => ({
    facet: facet("entity", { name, fieldRestrictions: { predefinedType: { restrictionType: "pattern", pattern } } }),
  })
  assert.equal(mergeEntityFacets([entity("IFCWALL", "A.*"), entity("IFCSLAB", "A.*")]).length, 1)
  assert.equal(mergeEntityFacets([entity("IFCWALL", "A.*"), entity("IFCSLAB", "B.*")]).length, 2)
  const imported = facet("entity", { name: "IFCSLAB", fieldRestrictions: { predefinedType: { pattern: "A.*", base: "xs:string", restrictionType: "pattern" } } })
  assert.equal(mergeEntityFacets([entity("IFCWALL", "A.*"), { facet: imported }]).length, 1)
})

test("validation accepts a restricted name and reports an empty restriction", async () => {
  const check = async (data: Record<string, unknown>) => (await validateGraphClientSide([spec, facet("property", data)], wire, "IFC4")).issues.map(issue => issue.field)
  const pattern = { restrictionType: "pattern", pattern: "Pset_.*" }
  assert.deepEqual(await check({ propertySet: "", baseName: "Reference", fieldRestrictions: { propertySet: pattern } }), [])
  assert.deepEqual(await check({ propertySet: "", baseName: "Reference", fieldRestrictions: { propertySet: { restrictionType: "enumeration", values: [] } } }), ["propertySet"])
})

test("the report spells out the restrictions", () => {
  const html = generateIdsReportHtml(reexport(fixture))
  assert.ok(html.includes("predefined type one of: FLAT_ROOF, SHED_ROOF"), "partOf predefined type")
  assert.ok(html.includes("&gt; 0., ≤ 1e3"), "exclusive bound")
  assert.ok(html.includes("<code>Pset_A.*</code> or <code>Pset_B.*</code>"), "several patterns")
})

test("a pattern next to numeric bounds keeps the numeric base", () => {
  const restriction: GraphNode = { ...facet("restriction", {}), id: "r", data: {
    restrictionType: "pattern", base: "xs:double", pattern: "[0-9]+",
    additional: [{ restrictionType: "bounds", minValue: "0", minExclusive: true }],
  } }
  const attribute = facet("attribute", { name: "OverallWidth" })
  const xml = compact(convertGraphToIdsXml([spec, attribute, restriction], [
    { id: "a", source: "facet", target: "r" }, { id: "b", source: "r", target: "spec", targetHandle: "requirements" },
  ]))
  assert.ok(xml.includes('<xs:restriction base="xs:double"><xs:pattern value="[0-9]+"/><xs:minExclusive value="0"/></xs:restriction>'), xml)
  assert.deepEqual(compareIdsMeaning(xml, reexport(xml)), [])
})

test("an optional Part Of is reported in requirements only", async () => {
  const node = facet("partOf", { entity: "IFCSPACE", cardinality: "optional" })
  const check = async (targetHandle: string) => (await validateGraphClientSide([spec, node], [{ ...wire[0], targetHandle }], "IFC4")).issues.length
  assert.equal(await check("requirements"), 1)
  assert.equal(await check("applicability"), 0)
})
