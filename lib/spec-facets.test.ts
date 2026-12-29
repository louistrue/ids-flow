import { test } from "node:test"
import assert from "node:assert/strict"
import type { GraphEdge, GraphNode } from "./graph-types"
import { createFacetIndex, getSectionFacets } from "./spec-facets"

const node = (id: string, type = "entity"): GraphNode =>
  ({ id, type, position: { x: 0, y: 0 }, data: { name: id } })
const edge = (source: string, target: string, targetHandle?: string): GraphEdge =>
  ({ id: `${source}-${target}`, source, target, targetHandle })

test("section order follows the first connection, with the first applicable restriction per facet", () => {
  const a = node("a"), b = node("b"), c = node("c")
  const first = node("first", "restriction"), second = node("second", "restriction")
  const nodes = [node("a", "property"), c, b, a, first, second, node("s", "spec"), node("t", "spec")]
  const direct = edge("a", "s", "requirements")
  const edges = [
    direct, edge("missing", "s", "requirements"), direct, edge("b", "s", "requirements"),
    edge("missing", "first"), edge("c", "first"), edge("a", "first"), edge("a", "second"),
    edge("first", "s", "requirements"), edge("second", "s", "requirements"),
    edge("second", "s", "applicability"), edge("a", "t", "requirements"),
  ]
  const index = createFacetIndex(nodes, edges)
  assert.equal(index.byId.get("a"), a)
  assert.deepEqual(index.outgoing.get("a"), [direct, direct, edges[6], edges[7], edges[11]])
  const expected = [{ facet: a, restriction: first }, { facet: b, restriction: undefined }, { facet: c, restriction: first }]
  assert.deepEqual(index.getSectionFacets("s", "requirements"), expected)
  assert.deepEqual(getSectionFacets(nodes, edges, "s", "requirements"), expected)
  assert.deepEqual(index.getSectionFacets("s", "applicability"), [{ facet: a, restriction: second }])
  assert.deepEqual(index.getSectionFacets("t", "requirements"), [{ facet: a, restriction: undefined }])
  assert.deepEqual(index.getSectionFacets("t", "applicability"), [])
})

test("only restrictions with no outgoing edges hang on a direct facet, including after in-place edits", () => {
  const facet = node("a"), r = node("r", "restriction"), other = node("other", "restriction")
  const nodes = [facet, r, other, node("s", "spec")]
  const edges = [
    edge("a", "s", "requirements"), edge("a", "missing"), edge("a", "r"), edge("a", "other"),
    edge("r", "missing"),
  ]
  const check = (restriction: GraphNode) => {
    const expected = [{ facet: nodes[0], restriction }]
    assert.deepEqual(createFacetIndex(nodes, edges).getSectionFacets("s", "requirements"), expected)
    assert.deepEqual(getSectionFacets(nodes, edges, "s", "requirements"), expected)
  }
  check(other)
  edges.pop()
  nodes[0] = node("a", "property")
  check(r)
})
