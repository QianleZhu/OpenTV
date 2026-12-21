import { describe, expect, it } from "vitest"
import type { Graph } from "./delta"
import { compileCommands } from "./commands"
import { listCanvasModels, validateCanvasGraph } from "./validate"

describe("validateCanvasGraph & listCanvasModels", () => {
  it("检出断连、端口不兼容、手写引用编号和超范围模型参数", () => {
    const graph: Graph = {
      nodes: [
        { id: "t1", type: "text", position: { x: 0, y: 0 }, data: { title: "剧本" } },
        { id: "i1", type: "image", position: { x: 200, y: 0 }, data: { prompt: "使用 @image1 生成" } },
        { id: "v1", type: "video", position: { x: 400, y: 0 }, data: { model: "seedance-2.0-mini", duration: 25 } },
      ],
      edges: [
        { id: "e-bad", source: "v1", target: "t1" },
        { id: "e-missing", source: "ghost", target: "i1" },
      ],
    }
    const result = validateCanvasGraph(graph)
    expect(result.valid).toBe(false)
    expect(result.issues.map(i => i.message).join("\n")).toContain("端点不存在")
    expect(result.issues.map(i => i.message).join("\n")).toContain("端口不兼容")
    expect(result.issues.map(i => i.message).join("\n")).toContain("@image1")
    expect(result.issues.map(i => i.message).join("\n")).toContain("超出")
  })

  it("layout 支持跳过人工移动节点并上报 skipped", () => {
    const graph: Graph = {
      nodes: [
        { id: "a", type: "image", position: { x: 123, y: 456 }, data: {} },
        { id: "b", type: "image", position: { x: 0, y: 0 }, data: {} },
      ],
      edges: [],
    }
    const out = compileCommands(graph, {
      commandId: "cmd1",
      baseVersion: null,
      operations: [{ op: "layout", nodes: ["a", "b"], direction: "LR", skipIds: ["a"] }],
    })
    expect(out.skipped).toEqual(["a"])
    expect(out.nodes.upsert.map(n => n.id)).toEqual(["b"])
  })

  it("列出当前模型注册表能力", () => {
    const models = listCanvasModels()
    expect(models.image.length).toBeGreaterThan(0)
    expect(models.video.length).toBeGreaterThan(0)
    expect(models.chat.length).toBeGreaterThan(0)
  })
})
