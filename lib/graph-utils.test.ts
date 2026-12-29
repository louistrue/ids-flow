import { test } from "node:test"
import assert from "node:assert/strict"
import type { GraphEdge, GraphNode } from "./graph-types"
import { getConnectedSpec, getEntityContext, isInRequirementsSection, prepareCanvasNodes } from "./graph-utils"

const node = (id: string, type = "entity", name = id): GraphNode =>
  ({ id, type, position: { x: 1, y: 2 }, data: { name } })
const edge = (source: string, target: string, targetHandle?: string): GraphEdge =>
  ({ id: `${source}-${target}`, source, target, targetHandle })

test("duplicate targets use the first node for routing and restriction flags, the last for section facets", () => {
  const property = node("p", "property")
  const restriction: GraphNode = {
    ...node("x", "restriction"),
    data: { restrictionType: "enumeration", values: ["IFCDOOR"] },
  }
  const entity = node("x", "entity", "IfcSlab")
  const nodes = [property, restriction, entity, node("s", "spec")]
  const edges = [edge("p", "x"), edge("x", "s", "requirements")]
  assert.equal(getConnectedSpec("p", nodes, edges), "s")
  assert.deepEqual(prepareCanvasNodes(nodes, edges, "stacked"), [
    { ...property, data: { name: "p", entityContext: "IFCSLAB", isInRequirements: true, hasRestriction: true, arrangeMode: "stacked" } },
    ...nodes.slice(1).map(n => ({
      ...n,
      data: { ...n.data, entityContext: "", isInRequirements: n.id === "x", hasRestriction: false, arrangeMode: "stacked" },
    })),
  ])

  // The same arrays can be edited between passes.
  nodes.splice(1, 2, entity, restriction)
  nodes.push(node("wall", "entity", "IfcWall"), node("other", "property"))
  edges.push(edge("wall", "x", "applicability"), edge("other", "s", "requirements"))
  const result = prepareCanvasNodes(nodes, edges, "grouped")
  assert.equal(getConnectedSpec("p", nodes, edges), "x")
  assert.equal(result[0].data.hasRestriction, false)
  assert.equal(result[0].data.entityContext, "IFCWALL")
  assert.equal(result[0].data.isInRequirements, true)
  assert.equal(result[5].data.entityContext, "IFCWALL +1")
})

test("shared facets take context and handles from the first path but check all edges for restrictions", () => {
  const nodes = [
    node("shared", "property"), node("a", "spec"), node("b", "spec"),
    node("ifcwall"), node("ifcdoor"), node("ifcslab"), node("r", "restriction"),
  ]
  const edges = [
    edge("shared", "a", "applicability"), edge("shared", "b", "requirements"), edge("shared", "r"),
    edge("ifcdoor", "a", "applicability"), edge("ifcwall", "a", "applicability"),
    edge("ifcdoor", "a", "applicability"), edge("ifcslab", "b", "requirements"),
  ]
  const result = prepareCanvasNodes(nodes, edges, "grouped")
  assert.equal(result[0].data.entityContext, "IFCDOOR +1")
  assert.equal(result[0].data.isInRequirements, false)
  assert.equal(result[0].data.hasRestriction, true)
  assert.equal(result[4].data.entityContext, "IFCWALL")

  edges.unshift(edge("shared", "r"), edge("r", "b", "requirements"), edge("r", "a", "applicability"))
  const shared = prepareCanvasNodes(nodes, edges, "grouped")[0]
  assert.equal(shared.data.entityContext, "IFCSLAB")
  assert.equal(shared.data.isInRequirements, true)
  assert.equal(shared.data.hasRestriction, true)
})

test("entity context merges restricted names in order and falls back to requirements after self-exclusion", () => {
  const restriction: GraphNode = {
    ...node("r", "restriction"),
    data: { restrictionType: "enumeration", values: ["IFCDOOR", "IFCWALL"] },
  }
  const nodes = [node("ifcwall"), node("ifcslab"), node("p", "property"), restriction, node("s", "spec")]
  const edges = [
    edge("ifcwall", "r"), edge("r", "s", "applicability"),
    edge("ifcslab", "s", "requirements"), edge("p", "s", "requirements"),
  ]
  const result = prepareCanvasNodes(nodes, edges, "grouped")
  assert.deepEqual(getEntityContext("p", nodes, edges), { entityNames: ["IFCWALL", "IFCDOOR"], specNodeId: "s" })
  assert.equal(result[0].data.entityContext, "IFCSLAB")
  assert.equal(result[2].data.entityContext, "IFCWALL +1")
  assert.equal(result[2].data.hasRestriction, false)
})

test("missing nodes and dangling restrictions preserve first-edge and two-hop handle semantics", () => {
  const nodes = [node("p", "property"), node("unwired"), node("dangling"), node("r", "restriction"), node("ifcwall")]
  const edges = [
    edge("p", "missing"), edge("missing", "s", "requirements"), edge("ifcwall", "missing", "applicability"),
    edge("dangling", "r"), edge("dangling", "s", "requirements"), edge("absent", "missing", "applicability"),
  ]
  const result = prepareCanvasNodes(nodes, edges, "grouped")
  assert.equal(getConnectedSpec("p", nodes, edges), "missing")
  assert.equal(isInRequirementsSection("p", edges), true)
  assert.equal(getConnectedSpec("dangling", nodes, edges), null)
  assert.deepEqual(result.slice(0, 3).map(({ data }) => [data.entityContext, data.isInRequirements, data.hasRestriction]), [
    ["IFCWALL", true, false],
    ["", false, false],
    ["", false, true],
  ])
})
