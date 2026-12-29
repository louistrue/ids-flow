import { test } from "node:test"
import assert from "node:assert/strict"
import { readFile } from "node:fs/promises"
import type { IFCDataAccessor } from "@ifc-lite/ids"
import type { GraphEdge, GraphNode, NodeData } from "./graph-types"
import { convertGraphToIdsXml } from "./ids-xml-converter"
import { validateGraphClientSide } from "./ids-client-validation"

// The schema files the browser loads from /generated
globalThis.fetch = async url => new Response(await readFile(`public${url}`, "utf8"))

const node = (id: string, type: string, data: Record<string, unknown>): GraphNode =>
  ({ id, type, position: { x: 0, y: 0 }, data: data as NodeData })
const edge = (source: string, target: string, targetHandle?: string): GraphEdge =>
  ({ id: `${source}-${target}`, source, target, targetHandle })

const spec = node("spec", "spec", { name: "Spec", ifcVersion: "IFC4", description: "" })
const wall = node("wall", "entity", { name: "IFCWALL" })
const slab = node("slab", "entity", { name: "IFCSLAB" })
const manufacturer = node("prop", "property", {
  propertySet: "Pset_ManufacturerTypeInformation", baseName: "Manufacturer", dataType: "IFCLABEL",
})

// A model of one wall, one slab and one door, each with a manufacturer
const elements: Record<number, string> = { 1: "IfcWall", 2: "IfcSlab", 3: "IfcDoor" }
const pset = {
  name: "Pset_ManufacturerTypeInformation",
  properties: [{ name: "Manufacturer", value: "ACME", dataType: "IFCLABEL" }],
}
const model: IFCDataAccessor = {
  getEntityType: id => elements[id],
  getEntityName: id => elements[id],
  getGlobalId: id => `guid-${id}`,
  getDescription: () => undefined,
  getObjectType: () => undefined,
  getEntitiesByType: type => Object.keys(elements).map(Number).filter(id => elements[id].toUpperCase() === type.toUpperCase()),
  getAllEntityIds: () => Object.keys(elements).map(Number),
  getAttribute: () => undefined,
  getPropertyValue: () => ({ value: "ACME", dataType: "IFCLABEL", propertySetName: pset.name, propertyName: "Manufacturer" }),
  getPropertySets: () => [pset],
  getClassifications: () => [],
  getMaterials: () => [],
  getParent: () => undefined,
}

async function check(edges: GraphEdge[]) {
  const { parseIDS, validateIDS } = await import("@ifc-lite/ids")
  const document = parseIDS(convertGraphToIdsXml([spec, wall, slab, manufacturer], edges))
  const report = await validateIDS(document, model, { modelId: "m", schemaVersion: "IFC4", entityCount: 3 })
  return report.specificationResults[0]
}

test("walls and slabs both pass a requirement for either (#65)", async () => {
  const result = await check([edge("prop", "spec", "applicability"), edge("wall", "spec", "requirements"), edge("slab", "spec", "requirements")])
  assert.equal(result.applicableCount, 3)
  assert.equal(result.passedCount, 2) // the door is the only failure
})

test("a specification for walls and slabs applies to both (#65)", async () => {
  const result = await check([edge("wall", "spec", "applicability"), edge("slab", "spec", "applicability"), edge("prop", "spec", "requirements")])
  assert.equal(result.applicableCount, 2)
  assert.equal(result.passedCount, 2)
})

const issues = async (nodes: GraphNode[], edges: GraphEdge[]) =>
  (await validateGraphClientSide(nodes, edges, "IFC4")).issues.map(i => `${i.severity} ${i.nodeId} ${i.field ?? ""}`.trim())

test("applicability without an entity is not reported", async () => {
  assert.deepEqual(await issues([spec, manufacturer, wall], [edge("prop", "spec", "applicability"), edge("wall", "spec", "requirements")]), [])
})

test("entities that do not fit into one facet are reported", async () => {
  const nodes = [spec, node("a", "entity", { name: "IFCWALL", predefinedType: "SOLIDWALL" }), node("b", "entity", { name: "IFCSLAB", predefinedType: "FLOOR" })]
  assert.deepEqual(await issues(nodes, [edge("a", "spec", "applicability"), edge("b", "spec", "applicability")]), ["error spec"])
  assert.deepEqual(await issues(nodes, [edge("a", "spec", "requirements"), edge("b", "spec", "requirements")]), ["warning spec"])
})

test("a property value needs a data type (#66)", async () => {
  const untyped = { propertySet: "Custom_Set", baseName: "Custom" }
  const toSpec = [edge("p", "spec", "requirements")]
  assert.deepEqual(await issues([spec, node("p", "property", untyped)], toSpec), [])
  assert.deepEqual(await issues([spec, node("p", "property", { ...untyped, value: "x" })], toSpec), ["error p dataType"])
  assert.deepEqual(await issues([spec, node("p", "property", { ...untyped, dataType: "IFCLABEL", value: "x" })], toSpec), [])

  const list = node("r", "restriction", { restrictionType: "enumeration", values: ["x"] })
  assert.deepEqual(await issues([spec, node("p", "property", untyped), list], [edge("p", "r"), edge("r", "spec", "requirements")]), ["error p dataType"])
})

test("property and entity checks recognize any restriction target and recheck edited edges", async () => {
  const nodes = [
    spec, node("e", "entity", {}), node("p", "property", { propertySet: "Custom_Set", baseName: "Custom" }),
    node("r", "restriction", { restrictionType: "pattern", pattern: ".+" }), node("r", "material", {}),
  ]
  const edges = [edge("p", "missing"), edge("e", "missing"), edge("p", "r"), edge("e", "r")]
  assert.deepEqual(await issues(nodes, edges), ["error p dataType"])
  edges.splice(2)
  assert.deepEqual(await issues(nodes, edges), ["error e name"])
})

test("optional Part Of errors follow node order and precede specification issues", async () => {
  const optional = (id: string) => node(id, "partOf", { cardinality: "optional", entity: "IFCSPACE" })
  const nodes = [
    spec, node("other", "spec", { name: "Other" }), optional("a"), optional("b"), optional("c"),
    node("r", "restriction", { restrictionType: "pattern", pattern: ".+" }),
    wall, node("floor", "entity", { name: "IFCSLAB", predefinedType: "FLOOR" }),
  ]
  const edges = [
    edge("b", "spec", "requirements"), edge("b", "other", "requirements"),
    edge("c", "spec", "applicability"), edge("c", "missing", "requirements"),
    edge("a", "r"), edge("r", "other", "requirements"),
    edge("wall", "spec", "requirements"), edge("floor", "spec", "requirements"),
  ]
  assert.deepEqual(await issues(nodes, edges), ["error a", "error b", "warning spec"])
  edges[5].targetHandle = "applicability"
  assert.deepEqual(await issues(nodes, edges), ["error b", "warning spec"])
})
