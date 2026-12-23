import { test } from "node:test"
import assert from "node:assert/strict"
import type { GraphEdge, GraphNode, NodeData } from "./graph-types"
import { convertGraphToIdsXml } from "./ids-xml-converter"
import { convertIdsXmlToGraph } from "./ids-xml-parser"
import { getEntityContext } from "./graph-utils"
import { generateIdsReportHtml } from "./ids-report"
import { findExistingNode } from "./node-layout"

const node = (id: string, type: string, data: Record<string, unknown>): GraphNode =>
  ({ id, type, position: { x: 0, y: 0 }, data: data as NodeData })
const edge = (source: string, target: string, targetHandle?: string): GraphEdge =>
  ({ id: `${source}-${target}`, source, target, targetHandle })

const spec = node("spec", "spec", { name: "Spec", ifcVersion: "IFC4", description: "" })
const wall = node("wall", "entity", { name: "IFCWALL", predefinedType: "" })
const slab = node("slab", "entity", { name: "IfcSlab", predefinedType: "" })
const property = node("prop", "property", {
  propertySet: "Pset_ManufacturerTypeInformation", baseName: "Manufacturer", dataType: "IFCLABEL", uri: "https://example.org/p", instructions: "Fill in",
})

const compact = (xml: string) => xml.replace(/>\s+</g, "><")
const section = (xml: string, name: string) =>
  compact(xml).match(new RegExp(`<ids:${name}[ />].*?(?=<ids:requirements|</ids:specification>)`))?.[0] ?? ""
const names = (...values: string[]) =>
  `<ids:name><xs:restriction base="xs:string">${values.map(v => `<xs:enumeration value="${v}"/>`).join("")}</xs:restriction></ids:name>`
const simpleName = (value: string) => `<ids:name><ids:simpleValue>${value}</ids:simpleValue></ids:name>`
const occurs = (min: string, max: string) => `<ids:applicability minOccurs="${min}" maxOccurs="${max}"`

function ids(applicability: string, requirements = "<ids:requirements/>"): string {
  return `<ids:ids xmlns:ids="http://standards.buildingsmart.org/IDS" xmlns:xs="http://www.w3.org/2001/XMLSchema">
    <ids:info><ids:title>Test</ids:title></ids:info>
    <ids:specifications><ids:specification name="Spec" ifcVersion="IFC4">${applicability}${requirements}</ids:specification></ids:specifications>
  </ids:ids>`
}

function reexport(xml: string): string {
  const { nodes, edges } = convertIdsXmlToGraph(xml)
  return convertGraphToIdsXml(nodes, edges)
}

for (const handle of ["applicability", "requirements"]) {
  test(`two entity nodes in ${handle} export as one facet with a list`, () => {
    const xml = convertGraphToIdsXml([spec, wall, slab], [edge("wall", "spec", handle), edge("slab", "spec", handle)])
    assert.ok(section(xml, handle).includes(`<ids:entity>${names("IFCWALL", "IFCSLAB")}</ids:entity>`), xml)
    assert.equal(compact(xml).match(/<ids:entity>/g)?.length, 1)
  })

  test(`an entity with alternatives in ${handle} survives export and re-import`, () => {
    const listed = node("e", "entity", { name: "IFCWALL", alternativeNames: ["IFCSLAB", "IFCROOF"], predefinedType: "" })
    const xml = convertGraphToIdsXml([spec, listed], [edge("e", "spec", handle)])
    assert.ok(section(xml, handle).includes(names("IFCWALL", "IFCSLAB", "IFCROOF")), xml)

    const { nodes } = convertIdsXmlToGraph(xml)
    const entities = nodes.filter(n => n.type === "entity")
    assert.equal(entities.length, 1)
    assert.equal(entities[0].data.name, "IFCWALL")
    assert.deepEqual(entities[0].data.alternativeNames, ["IFCSLAB", "IFCROOF"])
    assert.equal(reexport(xml), xml)
  })

  test(`a restriction between an entity and ${handle} is exported`, () => {
    const list = node("r", "restriction", { restrictionType: "enumeration", values: ["IFCWALL", "IFCSLAB"] })
    const edges = [edge("wall", "r"), edge("r", "spec", handle)]
    assert.ok(section(convertGraphToIdsXml([spec, wall, list], edges), handle).includes(names("IFCWALL", "IFCSLAB")))
  })

  test(`an entity name pattern in ${handle} survives import and export`, () => {
    const entity = `<ids:entity><ids:name><xs:restriction base="xs:string"><xs:pattern value="IFC(WALL|SLAB)"/></xs:restriction></ids:name></ids:entity>`
    const xml = handle === "applicability"
      ? ids(`<ids:applicability>${entity}</ids:applicability>`)
      : ids("<ids:applicability/>", `<ids:requirements>${entity}</ids:requirements>`)
    assert.ok(section(reexport(xml), handle).includes(entity))
  })
}

test("entities sharing a predefined type merge, others do not", () => {
  const typed = (id: string, name: string, predefinedType: string) => node(id, "entity", { name, predefinedType })
  const edges = [edge("a", "spec", "applicability"), edge("b", "spec", "applicability")]

  const same = convertGraphToIdsXml([spec, typed("a", "IFCWALL", "USERDEFINED"), typed("b", "IFCSLAB", "USERDEFINED")], edges)
  assert.ok(section(same, "applicability").includes(`${names("IFCWALL", "IFCSLAB")}<ids:predefinedType>`))

  const different = [spec, typed("a", "IFCWALL", "SOLIDWALL"), typed("b", "IFCSLAB", "FLOOR")]
  assert.throws(() => convertGraphToIdsXml(different, edges), /do not fit into one IDS entity facet/)

  // Requirements may hold several entity facets, so nothing is lost there
  const required = convertGraphToIdsXml(different, edges.map(e => ({ ...e, targetHandle: "requirements" })))
  assert.equal(compact(required).match(/<ids:entity>/g)?.length, 2)
})

test("the predefined type placeholder None is not exported", () => {
  const xml = convertGraphToIdsXml([spec, node("e", "entity", { name: "IFCWALL", predefinedType: "None" })], [edge("e", "spec", "applicability")])
  assert.ok(!xml.includes("predefinedType"))
})

test("applicability without an entity exports, with only the attributes the XSD allows there", () => {
  const xml = convertGraphToIdsXml([spec, property, wall], [edge("prop", "spec", "applicability"), edge("wall", "spec", "requirements")])
  assert.ok(section(xml, "applicability").startsWith(`${occurs("1", "unbounded")}><ids:property dataType="IFCLABEL">`), xml)
  assert.ok(section(xml, "requirements").includes(`<ids:entity>${simpleName("IFCWALL")}</ids:entity>`))
})

test("a specification without applicability facets still gets the required element", () => {
  const xml = convertGraphToIdsXml([spec, property], [edge("prop", "spec", "requirements")])
  assert.ok(section(xml, "applicability").startsWith(`${occurs("1", "unbounded")}/>`), xml)
  assert.ok(section(xml, "requirements").includes(`uri="https://example.org/p" instructions="Fill in"`))
})

for (const [min, max] of [["1", "unbounded"], ["0", "unbounded"], ["0", "0"]]) {
  test(`applicability ${min}..${max} survives import and export`, () => {
    const xml = reexport(ids(`${occurs(min, max)}><ids:entity>${simpleName("IFCWALL")}</ids:entity></ids:applicability>`))
    assert.ok(section(xml, "applicability").startsWith(`${occurs(min, max)}>`), xml)
  })
}

test("a restricted value in applicability survives import and export", () => {
  const value = `<ids:value><xs:restriction base="xs:string"><xs:enumeration value="R60"/><xs:enumeration value="R90"/></xs:restriction></ids:value>`
  const facet = `<ids:property dataType="IFCLABEL"><ids:propertySet><ids:simpleValue>Pset_WallCommon</ids:simpleValue></ids:propertySet><ids:baseName><ids:simpleValue>FireRating</ids:simpleValue></ids:baseName>${value}</ids:property>`
  assert.ok(section(reexport(ids(`<ids:applicability>${facet}</ids:applicability>`)), "applicability").includes(facet))
})

test("a property shared by two specifications keeps the restriction of each", () => {
  const spec2 = node("spec2", "spec", { name: "Second", ifcVersion: "IFC4", description: "" })
  const rating = node("r", "restriction", { restrictionType: "enumeration", values: ["R60"] })
  const xml = compact(convertGraphToIdsXml(
    [spec, spec2, property, rating],
    [edge("prop", "spec", "requirements"), edge("prop", "r"), edge("r", "spec2", "requirements")],
  ))
  const [first, second] = xml.split('name="Second"')
  assert.ok(!first.includes("R60"))
  assert.ok(second.includes('<xs:enumeration value="R60"/>'))
})

test("a facet is offered the property sets of every listed entity", () => {
  const { entityNames } = getEntityContext("prop", [spec, wall, slab, property], [
    edge("wall", "spec", "applicability"), edge("slab", "spec", "applicability"), edge("prop", "spec", "requirements"),
  ])
  assert.deepEqual(entityNames, ["IFCWALL", "IFCSLAB"])
})

test("templates reuse a node only when all its data matches", () => {
  const list = node("list", "entity", { name: "IFCWALL", alternativeNames: ["IFCSLAB"], predefinedType: "" })
  assert.equal(findExistingNode([list], "entity", { name: "IFCWALL", predefinedType: "" }), null)
  assert.equal(findExistingNode([list, wall], "entity", { name: "IFCWALL" })?.id, "wall")
})

test("the report lists the entities and escapes list values", () => {
  const listed = node("e", "entity", { name: "IFCWALL", alternativeNames: ["IFCSLAB"] })
  const evil = node("r", "restriction", { restrictionType: "enumeration", values: ["<img src=x onerror=alert(1)>", "b"] })
  const html = generateIdsReportHtml(convertGraphToIdsXml([spec, listed, property, evil], [
    edge("e", "spec", "applicability"), edge("prop", "r"), edge("r", "spec", "requirements"),
  ]))
  assert.ok(html.includes("one of: IFCWALL, IFCSLAB"))
  assert.ok(!html.includes("<img"))
})
