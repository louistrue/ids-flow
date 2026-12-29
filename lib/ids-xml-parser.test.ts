import { test } from "node:test"
import assert from "node:assert/strict"
import { convertIdsXmlToGraph } from "./ids-xml-parser"

function specification(applicability: string, requirements: string) {
  return `<specification name="Test" ifcVersion="IFC4">
    <applicability>${applicability}</applicability>
    <requirements>${requirements}</requirements>
  </specification>`
}

function positions(...specs: string[]) {
  const { nodes } = convertIdsXmlToGraph(
    `<ids xmlns:xs="http://www.w3.org/2001/XMLSchema"><specifications>${specs.join("")}</specifications></ids>`,
  )
  return nodes.map(({ id, position: { x, y } }) => [id, x, y])
}

const wall = "<entity><name><simpleValue>IFCWALL</simpleValue></name></entity>"
const material = "<material><value><simpleValue>Steel</simpleValue></value></material>"
const pattern = '<xs:restriction base="xs:string"><xs:pattern value="IFC.*"/></xs:restriction>'

test("each spec starts a new count but still avoids collisions with earlier specs", () => {
  assert.deepEqual(positions(specification(wall, material.repeat(4)), specification(wall, material)), [
    ["spec-1", 600, 150],
    ["entity-1", 100, 100],
    ["material-1", 100, 450],
    ["material-2", 100, 600],
    ["material-3", 100, 750],
    ["material-4", 100, 900],
    ["spec-2", 600, 950],
    ["entity-2", 100, 1060],
    ["material-5", 100, 1250],
  ])
})

test("emitted restrictions count in both sections and applicability entities always start at the top", () => {
  const entities = `<entity><name>${pattern}</name></entity>${wall}`
  const restricted = `<material><value>${pattern}</value></material>`
  assert.deepEqual(positions(specification(entities + material, wall + restricted + material)), [
    ["spec-1", 600, 150],
    ["entity-1", 100, 100],
    ["restriction-1", 350, 100],
    ["entity-2", 100, 260],
    ["material-1", 100, 550],
    ["entity-3", 100, 900],
    ["material-2", 100, 1050],
    ["restriction-2", 350, 1050],
    ["material-3", 100, 1350],
  ])
})

test("inline entity lists and field restrictions occupy only their facet's row", () => {
  const names = `<xs:restriction base="xs:string">
    <xs:enumeration value="IFCWALL"/><xs:enumeration value="IFCSLAB"/>
  </xs:restriction>`
  const entity = `<entity><name>${names}</name></entity>`
  const attribute = `<attribute><name>${pattern}</name></attribute>`
  assert.deepEqual(positions(specification(entity + attribute, material)), [
    ["spec-1", 600, 150],
    ["entity-1", 100, 100],
    ["attribute-1", 100, 250],
    ["material-1", 100, 600],
  ])
})
