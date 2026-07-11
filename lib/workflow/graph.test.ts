import { describe, expect, it } from "vitest"
import { validateGraph, workflowGraphSchema, type WorkflowGraph } from "./graph"

function graph(partial: Partial<WorkflowGraph>): WorkflowGraph {
  return { nodes: [], edges: [], ...partial }
}

describe("workflowGraphSchema", () => {
  it("parses a structurally valid graph", () => {
    const parsed = workflowGraphSchema.parse({
      nodes: [{ id: "n1", type: "script" }],
      edges: [],
    })
    expect(parsed.nodes).toHaveLength(1)
  })

  it("rejects an edge missing its ports", () => {
    expect(() =>
      workflowGraphSchema.parse({
        nodes: [],
        edges: [{ id: "e1", source: "a", target: "b" }],
      }),
    ).toThrow()
  })
})

describe("validateGraph", () => {
  it("accepts a type-matching pipeline", () => {
    const result = validateGraph(
      graph({
        nodes: [
          { id: "n1", type: "script" },
          { id: "n2", type: "generate_image" },
        ],
        edges: [
          {
            id: "e1",
            source: "n1",
            sourcePort: "text",
            target: "n2",
            targetPort: "prompt",
          },
        ],
      }),
    )
    expect(result).toEqual({ ok: true })
  })

  it("rejects an unknown node type", () => {
    const result = validateGraph(
      graph({ nodes: [{ id: "n1", type: "teleport" }] }),
    )
    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.errors.some((e) => e.includes("teleport"))).toBe(true)
    }
  })

  it("rejects an edge whose port types do not match", () => {
    const result = validateGraph(
      graph({
        nodes: [
          { id: "n1", type: "generate_image" },
          { id: "n2", type: "tts" },
        ],
        edges: [
          {
            id: "e1",
            source: "n1",
            sourcePort: "image",
            target: "n2",
            targetPort: "text",
          },
        ],
      }),
    )
    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.errors.some((e) => e.includes("e1"))).toBe(true)
    }
  })

  it("rejects an edge referencing a missing node", () => {
    const result = validateGraph(
      graph({
        nodes: [{ id: "n1", type: "script" }],
        edges: [
          {
            id: "e1",
            source: "n1",
            sourcePort: "text",
            target: "ghost",
            targetPort: "prompt",
          },
        ],
      }),
    )
    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.errors.some((e) => e.includes("ghost"))).toBe(true)
    }
  })

  it("rejects an edge referencing a port the node does not declare", () => {
    const result = validateGraph(
      graph({
        nodes: [
          { id: "n1", type: "script" },
          { id: "n2", type: "generate_image" },
        ],
        edges: [
          {
            id: "e1",
            source: "n1",
            sourcePort: "nope",
            target: "n2",
            targetPort: "prompt",
          },
        ],
      }),
    )
    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.errors.some((e) => e.includes("nope"))).toBe(true)
    }
  })

  it("allows one output to fan out to multiple inputs", () => {
    const result = validateGraph(
      graph({
        nodes: [
          { id: "n1", type: "script" },
          { id: "n2", type: "generate_image" },
          { id: "n3", type: "tts" },
        ],
        edges: [
          { id: "e1", source: "n1", sourcePort: "text", target: "n2", targetPort: "prompt" },
          { id: "e2", source: "n1", sourcePort: "text", target: "n3", targetPort: "text" },
        ],
      }),
    )
    expect(result).toEqual({ ok: true })
  })

  it("rejects two edges into the same input port (fan-in)", () => {
    const result = validateGraph(
      graph({
        nodes: [
          { id: "n1", type: "script" },
          { id: "n2", type: "script" },
          { id: "n3", type: "generate_image" },
        ],
        edges: [
          { id: "e1", source: "n1", sourcePort: "text", target: "n3", targetPort: "prompt" },
          { id: "e2", source: "n2", sourcePort: "text", target: "n3", targetPort: "prompt" },
        ],
      }),
    )
    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.errors.some((e) => e.includes("prompt"))).toBe(true)
    }
  })

  it("resolves a config-driven port type for the asset input node", () => {
    const result = validateGraph(
      graph({
        nodes: [
          {
            id: "n1",
            type: "asset_input",
            config: { assetId: "a1", kind: "audio" },
          },
          { id: "n2", type: "tts" },
        ],
        edges: [
          {
            id: "e1",
            source: "n1",
            sourcePort: "asset",
            target: "n2",
            targetPort: "text",
          },
        ],
      }),
    )
    // asset 按 kind 输出 audio，tts.text 期望 text → 不匹配
    expect(result.ok).toBe(false)
  })
})
