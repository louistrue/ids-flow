import { test } from "node:test"
import assert from "node:assert/strict"
import { convertIdsXmlToGraph } from "./ids-xml-parser"
import { convertGraphToIdsXml } from "./ids-xml-converter"

function ids(requirements: string): string {
  return `<?xml version="1.0" encoding="UTF-8"?>
<ids:ids xmlns:ids="http://standards.buildingsmart.org/IDS" xmlns:xs="http://www.w3.org/2001/XMLSchema">
  <ids:info><ids:title>Test</ids:title></ids:info>
  <ids:specifications>
    <ids:specification name="Spec" ifcVersion="IFC4">
      <ids:applicability minOccurs="0" maxOccurs="unbounded">
        <ids:entity><ids:name><ids:simpleValue>IFCWALL</ids:simpleValue></ids:name></ids:entity>
      </ids:applicability>
      <ids:requirements>${requirements}</ids:requirements>
    </ids:specification>
  </ids:specifications>
</ids:ids>`
}

function reexport(requirements: string): string {
  const { nodes, edges } = convertIdsXmlToGraph(ids(requirements))
  return convertGraphToIdsXml(nodes, edges)
}

function bases(xml: string): string[] {
  return [...xml.matchAll(/<xs:restriction base="([^"]+)"/g)].map(m => m[1])
}

function property(dataType: string, restriction: string): string {
  return `<ids:property dataType="${dataType}">
    <ids:propertySet><ids:simpleValue>Pset_Custom</ids:simpleValue></ids:propertySet>
    <ids:baseName><ids:simpleValue>Conditionscore</ids:simpleValue></ids:baseName>
    <ids:value>${restriction}</ids:value>
  </ids:property>`
}

const enumeration = (base: string) =>
  `<xs:restriction base="${base}">${[1, 2, 3, 4, 5].map(v => `<xs:enumeration value="${v}"/>`).join("")}</xs:restriction>`

test("an IFCINTEGER value list exports as xs:integer, even when it was saved as xs:string", () => {
  assert.deepEqual(bases(reexport(property("IFCINTEGER", enumeration("xs:string")))), ["xs:integer"])
})

test("bounds on a measure take the measure's base", () => {
  const bounds = `<xs:restriction base="xs:string"><xs:minInclusive value="0"/><xs:maxInclusive value="1"/></xs:restriction>`
  assert.deepEqual(bases(reexport(property("IFCLENGTHMEASURE", bounds))), ["xs:double"])
})

test("pattern restrictions stay xs:string whatever the data type", () => {
  const pattern = `<xs:restriction base="xs:integer"><xs:pattern value="[0-9]+"/></xs:restriction>`
  assert.deepEqual(bases(reexport(property("IFCINTEGER", pattern))), ["xs:string"])
})

test("length restrictions stay xs:string whatever the data type", () => {
  const length = `<xs:restriction base="xs:string"><xs:minLength value="1"/></xs:restriction>`
  assert.deepEqual(bases(reexport(property("IFCINTEGER", length))), ["xs:string"])
})

test("a restriction without a data type keeps the base it was imported with", () => {
  const attribute = `<ids:attribute>
    <ids:name><ids:simpleValue>Name</ids:simpleValue></ids:name>
    <ids:value>${enumeration("xs:integer")}</ids:value>
  </ids:attribute>`
  assert.deepEqual(bases(reexport(attribute)), ["xs:integer"])
})

test("a label value list stays xs:string", () => {
  assert.deepEqual(bases(reexport(property("IFCLABEL", enumeration("xs:string")))), ["xs:string"])
})

test("a typed base is dropped when a value does not fit it", () => {
  const values = `<xs:restriction base="xs:string"><xs:enumeration value="TRUE"/><xs:enumeration value="FALSE"/></xs:restriction>`
  assert.deepEqual(bases(reexport(property("IFCBOOLEAN", values))), ["xs:string"])
})

test("an imported base is dropped once the values no longer fit it", () => {
  const { nodes, edges } = convertIdsXmlToGraph(ids(`<ids:attribute>
    <ids:name><ids:simpleValue>Name</ids:simpleValue></ids:name>
    <ids:value>${enumeration("xs:integer")}</ids:value>
  </ids:attribute>`))
  const restriction = nodes.find(n => n.type === "restriction")!
  ;(restriction.data as { values: string[] }).values = ["Wall", "Slab"]
  assert.deepEqual(bases(convertGraphToIdsXml(nodes, edges)), ["xs:string"])
})

test("a numeric imported base survives a string data type", () => {
  const bounds = `<xs:restriction base="xs:double"><xs:minInclusive value="0"/></xs:restriction>`
  assert.deepEqual(bases(reexport(property("IFCLABEL", bounds))), ["xs:double"])
})

test("integer value lists sort numerically", () => {
  const values = `<xs:restriction base="xs:integer">${[10, 2, 1].map(v => `<xs:enumeration value="${v}"/>`).join("")}</xs:restriction>`
  const xml = reexport(property("IFCINTEGER", values))
  assert.deepEqual([...xml.matchAll(/<xs:enumeration value="(\d+)"/g)].map(m => m[1]), ["1", "2", "10"])
})
