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

function enumValues(xml: string): string[] {
  return [...xml.matchAll(/<xs:enumeration value="([^"]+)"/g)].map(m => m[1])
}

function property(dataType: string, restriction: string): string {
  return `<ids:property dataType="${dataType}">
    <ids:propertySet><ids:simpleValue>Pset_Custom</ids:simpleValue></ids:propertySet>
    <ids:baseName><ids:simpleValue>Conditionscore</ids:simpleValue></ids:baseName>
    <ids:value>${restriction}</ids:value>
  </ids:property>`
}

function attribute(restriction: string): string {
  return `<ids:attribute>
    <ids:name><ids:simpleValue>Name</ids:simpleValue></ids:name>
    <ids:value>${restriction}</ids:value>
  </ids:attribute>`
}

const enumeration = (base: string, values: unknown[] = [1, 2, 3, 4, 5]) =>
  `<xs:restriction base="${base}">${values.map(v => `<xs:enumeration value="${v}"/>`).join("")}</xs:restriction>`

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
  assert.deepEqual(bases(reexport(attribute(enumeration("xs:integer")))), ["xs:integer"])
})

test("a typed base is dropped when a value does not fit it", () => {
  assert.deepEqual(bases(reexport(property("IFCBOOLEAN", enumeration("xs:string", ["TRUE", "FALSE"])))), ["xs:string"])
})

test("an imported base is dropped once the values no longer fit it", () => {
  const { nodes, edges } = convertIdsXmlToGraph(ids(attribute(enumeration("xs:integer"))))
  const restriction = nodes.find(n => n.type === "restriction")!
  ;(restriction.data as { values: string[] }).values = ["Wall", "Slab"]
  assert.deepEqual(bases(convertGraphToIdsXml(nodes, edges)), ["xs:string"])
})

test("integer value lists sort numerically", () => {
  const xml = reexport(property("IFCINTEGER", enumeration("xs:integer", [10, 2, 1])))
  assert.deepEqual(enumValues(xml), ["1", "2", "10"])
})

test("a string data type overrides an imported numeric base on a value list", () => {
  assert.deepEqual(bases(reexport(property("IFCLABEL", enumeration("xs:integer", [1, 2])))), ["xs:string"])
})

test("bounds without a numeric base export as xs:double", () => {
  const bounds = `<xs:restriction base="xs:string"><xs:minInclusive value="0"/><xs:maxInclusive value="10"/></xs:restriction>`
  assert.deepEqual(bases(reexport(attribute(bounds))), ["xs:double"])
})

test("INF and NaN sort deterministically", () => {
  const xml = reexport(property("IFCREAL", enumeration("xs:double", [5, "INF", 1, "NaN", "-INF", 3])))
  assert.deepEqual(enumValues(xml), ["-INF", "1", "3", "5", "INF", "NaN"])
})

test("bounds on a string or boolean data type stay xs:string", () => {
  const bounds = `<xs:restriction base="xs:double"><xs:minInclusive value="0"/><xs:maxInclusive value="1"/></xs:restriction>`
  assert.deepEqual(bases(reexport(property("IFCLABEL", bounds) + property("IFCBOOLEAN", bounds))), ["xs:string", "xs:string"])
})

test("date value lists stay xs:string", () => {
  assert.deepEqual(bases(reexport(property("IFCDATE", enumeration("xs:string", ["2026-01-31"])))), ["xs:string"])
})

test("an unknown or prototype-named base falls back to xs:string", () => {
  assert.deepEqual(bases(reexport(attribute(enumeration("toString", ["a"])) + attribute(enumeration("xs:anyURI", ["a"])))), ["xs:string", "xs:string"])
})

test("+INF is not an xs:double literal", () => {
  assert.deepEqual(bases(reexport(property("IFCREAL", enumeration("xs:double", ["+INF", 1])))), ["xs:string"])
})

test("boolean value lists stay xs:string, since xs:boolean takes no enumeration", () => {
  assert.deepEqual(bases(reexport(property("IFCBOOLEAN", enumeration("xs:boolean", ["true", "false"])))), ["xs:string"])
})
