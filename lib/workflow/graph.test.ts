import { describe, expect, it } from "vitest"
import {
  descendantNodeIds,
  findDanglingRequiredInputs,
  validateGraph,
  workflowGraphSchema,
  type WorkflowGraph,
} from "./graph"

function graph(partial: Partial<WorkflowGraph>): WorkflowGraph {
  return { nodes: [], edges: [], ...partial }
}

describe("descendantNodeIds", () => {
  // a → b → d ; a → c → d ; d → e(菱形 + 汇合)
  const g = graph({
    nodes: ["a", "b", "c", "d", "e"].map((id) => ({ id, type: "agent" })),
    edges: [
      { id: "1", source: "a", sourcePort: "o", target: "b", targetPort: "i" },
      { id: "2", source: "a", sourcePort: "o", target: "c", targetPort: "i" },
      { id: "3", source: "b", sourcePort: "o", target: "d", targetPort: "i" },
      { id: "4", source: "c", sourcePort: "o", target: "d", targetPort: "i" },
      { id: "5", source: "d", sourcePort: "o", target: "e", targetPort: "i" },
    ],
  })

  it("collects all transitive descendants, excluding the node itself", () => {
    expect([...descendantNodeIds(g, "a")].sort()).toEqual(["b", "c", "d", "e"])
    expect([...descendantNodeIds(g, "b")].sort()).toEqual(["d", "e"])
    expect([...descendantNodeIds(g, "e")]).toEqual([])
  })
})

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

  it("accepts an image[] → image[] edge (aggregate into reference-to-video)", () => {
    const result = validateGraph(
      graph({
        nodes: [
          { id: "agg", type: "aggregate_image" },
          { id: "ref", type: "generate_video_reference" },
        ],
        edges: [
          {
            id: "e1",
            source: "agg",
            sourcePort: "images",
            target: "ref",
            targetPort: "images",
          },
        ],
      }),
    )
    expect(result).toEqual({ ok: true })
  })

  it("rejects a scalar image → image[] edge (must go through the aggregate node)", () => {
    const result = validateGraph(
      graph({
        nodes: [
          { id: "img", type: "generate_image" },
          { id: "ref", type: "generate_video_reference" },
        ],
        edges: [
          {
            id: "e1",
            source: "img",
            sourcePort: "image",
            target: "ref",
            targetPort: "images",
          },
        ],
      }),
    )
    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.errors.some((e) => e.includes("image → image[]"))).toBe(true)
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

  it("rejects a typed asset source edge whose type mismatches the target", () => {
    const result = validateGraph(
      graph({
        nodes: [
          { id: "n1", type: "asset_audio", config: { assetId: "a1" } },
          { id: "n2", type: "tts" },
        ],
        edges: [
          {
            id: "e1",
            source: "n1",
            sourcePort: "audio",
            target: "n2",
            targetPort: "text",
          },
        ],
      }),
    )
    // 素材音频输出 audio,tts.text 期望 text → 不匹配
    expect(result.ok).toBe(false)
  })

  it("accepts the agent structured output edge when JSON output is on", () => {
    const result = validateGraph(
      graph({
        nodes: [
          { id: "a", type: "agent", config: { jsonOutput: true } },
          { id: "x", type: "extract" },
        ],
        edges: [
          { id: "e1", source: "a", sourcePort: "output", target: "x", targetPort: "data" },
        ],
      }),
    )
    expect(result.ok).toBe(true)
  })

  it("rejects an edge from the agent text port when JSON output is on (port hidden)", () => {
    const result = validateGraph(
      graph({
        nodes: [
          { id: "a", type: "agent", config: { jsonOutput: true } },
          { id: "t", type: "tts" },
        ],
        edges: [
          { id: "e1", source: "a", sourcePort: "text", target: "t", targetPort: "text" },
        ],
      }),
    )
    // jsonOutput 开启时 text 端口不存在 → 该连线非法
    expect(result.ok).toBe(false)
  })

  it("accepts the agent text output edge when JSON output is off", () => {
    const result = validateGraph(
      graph({
        nodes: [
          { id: "a", type: "agent", config: { jsonOutput: false } },
          { id: "t", type: "tts" },
        ],
        edges: [
          { id: "e1", source: "a", sourcePort: "text", target: "t", targetPort: "text" },
        ],
      }),
    )
    expect(result.ok).toBe(true)
  })
})

describe("findDanglingRequiredInputs(必填输入未连线)", () => {
  it("生成节点 prompt 悬空被标记;已连的 image 不标记", () => {
    const dangling = findDanglingRequiredInputs(
      graph({
        nodes: [
          { id: "img", type: "generate_image" },
          { id: "vid", type: "generate_video_frames" },
        ],
        // vid.image ← img.image 连了,但 img.prompt / vid.prompt 都没连
        edges: [{ id: "e1", source: "img", sourcePort: "image", target: "vid", targetPort: "image" }],
      }),
    )
    expect(dangling.some((d) => d.includes("img") && d.includes("prompt"))).toBe(true)
    expect(dangling.some((d) => d.includes("vid") && d.includes("prompt"))).toBe(true)
    // vid.image 已连,不该出现
    expect(dangling.some((d) => d.includes('"image"'))).toBe(false)
  })

  it("必填输入都连上 → 无悬空", () => {
    expect(
      findDanglingRequiredInputs(
        graph({
          nodes: [
            { id: "s", type: "script" },
            { id: "img", type: "generate_image" },
          ],
          edges: [{ id: "e1", source: "s", sourcePort: "text", target: "img", targetPort: "prompt" }],
        }),
      ),
    ).toEqual([])
  })
})
