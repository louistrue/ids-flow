import { test } from "node:test"
import assert from "node:assert/strict"
import { SPEC_TEMPLATES, resolveTemplateEdges } from "./templates"

for (const template of SPEC_TEMPLATES) {
  test(`template "${template.id}" connects every node to its specification`, () => {
    const edges = resolveTemplateEdges(template)
    assert.equal(template.nodes[0].type, "spec")

    for (const { source, target, targetHandle } of edges) {
      assert.ok(template.nodes[source], `edge source ${source} exists`)
      assert.ok(template.nodes[target], `edge target ${target} exists`)
      if (target === 0) assert.ok(targetHandle, `edge ${source} -> spec names a section`)
      else assert.equal(template.nodes[target].type, "restriction")
    }
    template.nodes.slice(1).forEach((node, i) => {
      assert.equal(edges.filter(e => e.source === i + 1).length, 1, `${node.type} ${i + 1} has one connection`)
    })
  })
}
