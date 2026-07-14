import { describe, expect, it } from "vitest"
import { validateGraph } from "./graph"
import { buildDefaultGraph } from "./default-workflow"

describe("buildDefaultGraph", () => {
  const graph = buildDefaultGraph()

  it("passes graph validation (seed must never rot)", () => {
    expect(validateGraph(graph)).toEqual({ ok: true })
  })

  it("starts from the inspiration input and ends at publish", () => {
    const types = graph.nodes.map((n) => n.type)
    expect(types).toContain("inspiration_input")
    expect(types).toContain("publish")
  })

  it("demonstrates fan-out: script text feeds two consumers", () => {
    const fromScriptText = graph.edges.filter(
      (e) => e.source === "script" && e.sourcePort === "text",
    )
    expect(fromScriptText.length).toBeGreaterThanOrEqual(2)
  })

  it("positions every node for the canvas", () => {
    for (const node of graph.nodes) {
      expect(node.position).toBeDefined()
    }
  })
})
