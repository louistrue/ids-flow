import assert from "node:assert/strict"
import { test } from "node:test"
import { findUsages, listValues, replaceValue, SHARED_FIELDS } from "./bulk-edit"
import type { GraphEdge, GraphNode, NodeData } from "./graph-types"
import { convertGraphToIdsXml } from "./ids-xml-converter"
import { convertIdsXmlToGraph } from "./ids-xml-parser"
import { readMetadata } from "./project-session-store"
import { clearRevisions, compareStates, loadRevisions, saveRevision } from "./revisions"
import {
  copyBelow,
  duplicateSpecifications,
  extractSpecifications,
  fingerprint,
  specificationContent,
  specsOf,
} from "./spec-graph"

const node = (id: string, type: string, data: Record<string, unknown>, y = 0): GraphNode => ({
  id,
  type,
  position: { x: 0, y },
  data: data as unknown as NodeData,
})
const edge = (source: string, target: string, targetHandle?: string): GraphEdge => ({
  id: `${source}-${target}`,
  source,
  target,
  targetHandle,
})

// Two specifications share the entity; the property of S1 has a restriction
const nodes = [
  node("S1", "spec", { name: "Walls", ifcVersion: "IFC4", identifier: "W-1" }, 0),
  node("S2", "spec", { name: "Doors", ifcVersion: "IFC4" }, 500),
  node("E", "entity", { name: "IFCWALL", alternativeNames: ["IFCSLAB"] }, 0),
  node("P", "property", { propertySet: "Pset_Old", baseName: "Fire" }, 100),
  node("R", "restriction", { restrictionType: "enumeration", values: ["R30", "R60"] }, 100),
  node("Q", "property", { propertySet: "Pset_Old", baseName: "Load" }, 600),
  node("Loose", "property", { propertySet: "Pset_Old", baseName: "Loose" }, 900),
]
const edges = [
  edge("E", "S1", "applicability"),
  edge("E", "S2", "applicability"),
  edge("P", "R"),
  edge("R", "S1", "requirements"),
  edge("Q", "S2", "requirements"),
]
const field = (label: string) => SHARED_FIELDS.find(f => f.label === label)!
const ids = (list: GraphNode[]) => list.map(n => n.id)

test("a specification is taken with its facets and restrictions, not with those of others", () => {
  const part = extractSpecifications(nodes, edges, ["S1"])
  assert.deepEqual(ids(part.nodes), ["S1", "E", "P", "R"])
  assert.deepEqual(part.edges.map(e => e.id), ["E-S1", "P-R", "R-S1"])
})

test("a restriction that only hangs on a facet comes along", () => {
  const part = extractSpecifications(nodes, [edge("P", "S1", "requirements"), edge("P", "R")], ["S1"])
  assert.deepEqual(ids(part.nodes), ["S1", "P", "R"])
})

test("a duplicated specification says the same and shares nothing", () => {
  const copy = duplicateSpecifications(nodes, edges, ["S1"])
  const spec = copy.nodes.find(n => n.type === "spec")!
  assert.equal((spec.data as { name: string }).name, "Walls (copy)")
  assert.equal((spec.data as { identifier?: string }).identifier, undefined)
  assert.equal(new Set([...ids(nodes), ...ids(copy.nodes)]).size, nodes.length + copy.nodes.length)

  const original = extractSpecifications(nodes, edges, ["S1"])
  const plain = (n: GraphNode) => ({ ...n, data: { ...n.data, name: "", identifier: undefined } as NodeData })
  assert.equal(
    specificationContent(copy.nodes, copy.edges, plain(spec)),
    specificationContent(original.nodes, original.edges, plain(nodes[0])),
  )

  const values = copy.nodes.find(n => n.type === "restriction")!.data as { values: string[] }
  values.values.push("R90")
  assert.deepEqual((nodes[4].data as { values: string[] }).values, ["R30", "R60"])
})

test("duplicates are placed below everything else, each below the one before", () => {
  const copy = duplicateSpecifications(nodes, edges, ["S1", "S2"])
  const tops = ["Walls (copy)", "Doors (copy)"].map(name =>
    copy.nodes.find(n => (n.data as { name?: string }).name === name)!.position.y,
  )
  assert.ok(tops[0] > 900)
  assert.ok(tops[1] > tops[0])
})

test("specifications of another file keep their meaning through export", () => {
  const other = convertIdsXmlToGraph(convertGraphToIdsXml(nodes, edges))
  const [first] = other.nodes.filter(n => n.type === "spec")
  const added = copyBelow(nodes, extractSpecifications(other.nodes, other.edges, [first.id]))
  const merged = convertIdsXmlToGraph(convertGraphToIdsXml([...nodes, ...added.nodes], [...edges, ...added.edges]))
  const specs = merged.nodes.filter(n => n.type === "spec")
  assert.equal(specs.length, 3)
  const [walls, , again] = specs.map(spec => specificationContent(merged.nodes, merged.edges, spec))
  assert.equal(again, walls)
})

test("specsOf follows restrictions", () => {
  assert.deepEqual(ids(specsOf("P", nodes, edges)), ["S1"])
  assert.deepEqual(ids(specsOf("E", nodes, edges)), ["S1", "S2"])
  assert.deepEqual(ids(specsOf("S2", nodes, edges)), ["S2"])
  assert.deepEqual(ids(specsOf("Loose", nodes, edges)), [])
})

test("moving a node is not a change; editing, connecting, the version and the metadata are", () => {
  const state = { nodes, edges, ifcVersion: "IFC4", idsMetadata: { title: "T", fileName: "a.ids" } }
  const before = fingerprint(state)
  assert.equal(fingerprint({ ...state, nodes: nodes.map(n => ({ ...n, position: { x: 9, y: 9 } })) }), before)
  assert.equal(fingerprint({ ...state, idsMetadata: { title: "T", fileName: "b.ids" } }), before)
  for (const change of [
    { edges: edges.slice(1) },
    { nodes: [node("S1", "spec", { name: "Other" }), ...nodes.slice(1)] },
    { ifcVersion: "IFC2X3" },
    { idsMetadata: { title: "U" } },
  ]) assert.notEqual(fingerprint({ ...state, ...change }), before)
})

test("stored metadata keeps texts only", () => {
  assert.deepEqual(readMetadata({ title: "T", author: {}, version: 1, other: "x" }), { title: "T", version: "1" })
  for (const value of [null, undefined, "x", {}, { title: 1 }]) assert.equal(readMetadata(value), null)
})

test("bulk edit lists values by use and shows the specifications they reach", () => {
  assert.deepEqual(listValues(nodes, edges, field("Property set")), [{ value: "Pset_Old", count: 3 }])
  assert.deepEqual(listValues(nodes, edges, field("Entity")).map(v => v.value), ["IFCSLAB", "IFCWALL"])
  assert.deepEqual(
    findUsages(nodes, edges, field("Property set"), "Pset_Old").map(u => [u.node.id, ids(u.specs)]),
    [["P", ["S1"]], ["Q", ["S2"]], ["Loose", []]],
  )
})

test("bulk edit changes only the chosen facets", () => {
  const changed = replaceValue(nodes, edges, field("Property set"), "Pset_Old", " Pset_New ", new Set(["P", "E"]))
  const sets = changed.map(n => (n.data as { propertySet?: string }).propertySet)
  assert.deepEqual(sets, [undefined, undefined, undefined, "Pset_New", undefined, "Pset_Old", "Pset_Old"])
  assert.equal(changed[2], nodes[2])
})

test("bulk edit replaces an entity inside a list, in capitals and without repeating it", () => {
  const swap = (from: string, to: string) =>
    replaceValue(nodes, edges, field("Entity"), from, to, new Set(["E"]))[2].data as { name: string; alternativeNames: string[] }
  assert.deepEqual([swap("IFCSLAB", "IfcRoof").name, swap("IFCSLAB", "IfcRoof").alternativeNames], ["IFCWALL", ["IFCROOF"]])
  assert.deepEqual([swap("IFCWALL", "ifcslab").name, swap("IFCWALL", "ifcslab").alternativeNames], ["IFCSLAB", []])
})

test("bulk edit leaves a value alone that a restriction node decides", () => {
  const part = [
    node("V", "property", { propertySet: "A", baseName: "B", value: "left over" }),
    node("W", "entity", { name: "IFCWALL" }),
    node("L", "entity", { name: "IFCSLAB" }),
    node("Pattern", "restriction", { restrictionType: "pattern", pattern: "x" }),
    node("List", "restriction", { restrictionType: "enumeration", values: ["IFCROOF"] }),
  ]
  const wires = [edge("V", "Pattern"), edge("W", "Pattern"), edge("L", "List")]
  assert.deepEqual(listValues(part, wires, field("Property value")), [])
  assert.deepEqual(listValues(part, wires, field("Property set")), [{ value: "A", count: 1 }])
  assert.deepEqual(listValues(part, wires, field("Entity")), [{ value: "IFCSLAB", count: 1 }])
})

test("bulk edit leaves restricted fields alone", () => {
  const restricted = node("X", "property", {
    propertySet: "Pset_Old",
    fieldRestrictions: { propertySet: { restrictionType: "pattern", pattern: "Pset_.*" } },
  })
  assert.deepEqual(listValues([restricted], [], field("Property set")), [])
  assert.equal(replaceValue([restricted], [], field("Property set"), "Pset_Old", "New", new Set(["X"]))[0], restricted)
})

function memoryStore(capacity = Infinity) {
  const data = new Map<string, string>()
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => {
      if (value.length > capacity) throw new Error("QuotaExceededError")
      data.set(key, value)
    },
    removeItem: (key: string) => void data.delete(key),
  }
}
const state = (name: string) => ({ nodes: [node("S", "spec", { name })], edges: [], ifcVersion: "IFC4" })

test("revisions keep the newest 20, without repeating the last one", () => {
  const store = memoryStore()
  for (let i = 0; i < 25; i++) assert.ok(saveRevision(state(`v${i}`), `r${i}`, store))
  assert.ok(saveRevision(state("v24"), "again", store))
  const saved = loadRevisions(store)
  assert.equal(saved.length, 20)
  assert.equal(saved[0].reason, "r24")
  assert.equal(new Set(saved.map(r => r.id)).size, 20)
  assert.ok(saveRevision({ nodes: [], edges: [], ifcVersion: "IFC4" }, "empty", store))
  assert.equal(loadRevisions(store).length, 20)
  clearRevisions(store)
  assert.deepEqual(loadRevisions(store), [])
})

test("a full browser store gives up old revisions, and says so if nothing fits", () => {
  const one = memoryStore()
  saveRevision(state("x"), "r", one)
  const size = one.getItem("idsedit-revisions")!.length
  const small = memoryStore(size * 3)
  for (let i = 0; i < 9; i++) assert.ok(saveRevision(state(`${i}`), `${i}`, small))
  const kept = loadRevisions(small)
  assert.equal(kept[0].reason, "8")
  assert.ok(kept.length >= 2 && kept.length <= 3)
  assert.equal(saveRevision(state("x"), "r", memoryStore(10)), false)
})

test("a browser that blocks storage does not break the editor", () => {
  const blocked = Object.getOwnPropertyDescriptor(globalThis, "localStorage")
  Object.defineProperty(globalThis, "localStorage", { configurable: true, get: () => { throw new Error("SecurityError") } })
  try {
    assert.deepEqual(loadRevisions(), [])
    assert.equal(saveRevision(state("x"), "r"), false)
    assert.equal(clearRevisions(), false)
  } finally {
    if (blocked) Object.defineProperty(globalThis, "localStorage", blocked)
    else Reflect.deleteProperty(globalThis, "localStorage")
  }
})

test("damaged revisions are ignored", () => {
  const store = memoryStore()
  store.setItem("idsedit-revisions", "not json")
  assert.deepEqual(loadRevisions(store), [])
  store.setItem("idsedit-revisions", JSON.stringify([null, 1, { id: "a" }]))
  assert.deepEqual(loadRevisions(store), [])
})

test("the restore preview names what comes back, goes away and changes", () => {
  const spec = (id: string, name: string, description = "") => node(id, "spec", { name, description })
  const current = { nodes: [spec("a", "Same"), spec("b", "Edited", "new"), spec("c", "Extra")], edges: [] }
  const target = { nodes: [spec("x", "Same"), spec("b", "Edited", "old"), spec("z", "Lost")], edges: [] }
  assert.deepEqual(compareStates(current, target), {
    added: ["Lost"],
    removed: ["Extra"],
    changed: ["Edited"],
    unchanged: 1,
  })
  // Two imported files can give the same id to different specifications
  const other = compareStates({ nodes: [spec("b", "Walls")], edges: [] }, { nodes: [spec("b", "Doors")], edges: [] })
  assert.deepEqual([other.added, other.removed, other.changed], [["Doors"], ["Walls"], []])
})
