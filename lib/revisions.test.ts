import assert from "node:assert/strict"
import { test } from "node:test"
import type { GraphNode } from "./graph-types"
import { compareStates } from "./revisions"
import { copyGraph, type GraphPart } from "./spec-graph"

function specifications(prefix: string, rows: [string, string][]): GraphPart {
  const nodes = rows.map(([name, description], i): GraphNode => ({
    id: prefix + i,
    type: "spec",
    position: { x: 0, y: i },
    data: { name, description, ifcVersion: "IFC4" },
  }))
  return { nodes, edges: [] }
}

test("exact matches take priority even when an edited duplicate comes first", () => {
  const current = specifications("current", [["Walls", "A"], ["Doors", "B"]])
  const target = specifications("target", [
    ["Walls", "edited"], ["Slabs", "new"], ["Walls", "A"], ["Doors", "edited"], ["Walls", "A"],
  ])
  assert.deepEqual(compareStates(current, target), {
    added: ["Walls", "Slabs", "Walls"],
    removed: [],
    changed: ["Doors"],
    unchanged: 1,
  })
})

test("both passes consume the first remaining duplicate and preserve each graph's order", () => {
  const current = specifications("current", [
    ["Walls", "A"], ["Roofs", ""], ["Walls", "A"], ["Doors", "B"],
    ["Slabs", ""], ["Doors", "C"], ["Beams", "D"],
  ])
  const target = specifications("target", [
    ["Beams", "edited"], ["Walls", "A"], ["Doors", "edited"], ["Beams", "extra"],
  ])
  assert.deepEqual(compareStates(current, target), {
    added: ["Beams"],
    removed: ["Roofs", "Walls", "Slabs", "Doors"],
    changed: ["Beams", "Doors"],
    unchanged: 1,
  })
})

test("regenerated ids and reordered nodes preserve content, but rewiring a restriction changes it", () => {
  const current = specifications("s", [["Walls", ""], ["Doors", ""]])
  current.nodes.push(
    { id: "p", type: "property", position: { x: 0, y: 0 }, data: { propertySet: "Pset", baseName: "Fire" } },
    { id: "r", type: "restriction", position: { x: 0, y: 1 }, data: { restrictionType: "pattern", pattern: "R.*" } },
  )
  current.edges.push(
    { id: "a", source: "p", target: "r" },
    { id: "b", source: "r", target: "s0", targetHandle: "requirements" },
    { id: "c", source: "p", target: "s1", targetHandle: "requirements" },
  )
  const target = copyGraph(current, { x: 50, y: 70 })
  const [walls, doors] = target.nodes
  target.nodes.reverse()
  assert.deepEqual(compareStates(current, target), { added: [], removed: [], changed: [], unchanged: 2 })

  target.edges[1].target = doors.id
  target.edges[2].target = walls.id
  assert.deepEqual(compareStates(current, target), {
    added: [], removed: [], changed: ["Doors", "Walls"], unchanged: 0,
  })
})
