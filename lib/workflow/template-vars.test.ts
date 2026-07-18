import { describe, expect, it } from "vitest"
import type { WorkflowGraph } from "./graph"
import { resolveTemplateContext, validateTemplate, findTemplateIssues } from "./template-vars"

function graph(partial: Partial<WorkflowGraph>): WorkflowGraph {
  return { nodes: [], edges: [], ...partial }
}

describe("resolveTemplateContext", () => {
  it("offers only input + params when the node has no upstream", () => {
    const ctx = resolveTemplateContext("agent1", graph({ nodes: [{ id: "agent1", type: "agent" }] }))
    expect(ctx.hasInput).toBe(false)
    expect(ctx.inputFields).toBeNull()
    expect(ctx.vars.map((v) => v.expr)).toEqual(["input", "topic"])
  })

  it("reads a static upstream schema (inspiration_input → fields)", () => {
    const ctx = resolveTemplateContext(
      "agent1",
      graph({
        nodes: [
          { id: "insp", type: "inspiration_input" },
          { id: "agent1", type: "agent" },
        ],
        edges: [
          { id: "e", source: "insp", sourcePort: "spec", target: "agent1", targetPort: "input" },
        ],
      }),
    )
    expect(ctx.hasInput).toBe(true)
    expect(ctx.inputFields).toEqual(["topic", "angle", "characters"])
    expect(ctx.vars.map((v) => v.expr)).toContain("input.topic")
    expect(ctx.vars.map((v) => v.expr)).toContain("input.characters")
  })

  it("reads a config-driven upstream schema (agent outputSchema → fields)", () => {
    const ctx = resolveTemplateContext(
      "writer",
      graph({
        nodes: [
          {
            id: "planner",
            type: "agent",
            config: {
              jsonOutput: true,
              outputSchema: [
                { key: "title", type: "string", description: "书名" },
                { key: "", type: "string", description: "空键忽略" },
              ],
            },
          },
          { id: "writer", type: "agent" },
        ],
        edges: [
          { id: "e", source: "planner", sourcePort: "output", target: "writer", targetPort: "input" },
        ],
      }),
    )
    expect(ctx.inputFields).toEqual(["title"])
    expect(ctx.vars.find((v) => v.expr === "input.title")?.label).toBe("书名")
  })

  it("leaves inputFields null when the upstream output has no declared schema", () => {
    // agent 未开 JSON → output 端口隐藏,这里直接连 text 也不该有结构;用 script(text 输出)兜底
    const ctx = resolveTemplateContext(
      "agent1",
      graph({
        nodes: [
          { id: "planner", type: "agent", config: { jsonOutput: true } }, // 开了但没填 schema
          { id: "agent1", type: "agent" },
        ],
        edges: [
          { id: "e", source: "planner", sourcePort: "output", target: "agent1", targetPort: "input" },
        ],
      }),
    )
    expect(ctx.hasInput).toBe(true)
    expect(ctx.inputFields).toBeNull() // schema 空 → 结构未知,不误报
  })
})

describe("validateTemplate", () => {
  const ctx = {
    vars: [],
    knownParams: ["topic"],
    inputFields: ["title", "summary"],
    hasInput: true,
  }

  it("passes clean templates", () => {
    expect(validateTemplate("《{{input.title}}》 主题 {{topic}}", ctx)).toEqual([])
  })

  it("flags unclosed braces", () => {
    const issues = validateTemplate("{{input.title}", ctx)
    expect(issues.some((i) => i.level === "error")).toBe(true)
  })

  it("flags empty expression", () => {
    expect(validateTemplate("{{}}", ctx).some((i) => i.level === "error")).toBe(true)
  })

  it("warns on a field the upstream schema does not declare", () => {
    const issues = validateTemplate("{{input.nope}}", ctx)
    expect(issues.some((i) => i.level === "warning" && i.message.includes("nope"))).toBe(true)
  })

  it("warns on an unknown bare variable (likely a typo for input.x)", () => {
    const issues = validateTemplate("{{titel}}", ctx)
    expect(issues.some((i) => i.level === "warning")).toBe(true)
  })

  it("does not validate input paths when the schema is unknown", () => {
    const opaque = { ...ctx, inputFields: null }
    expect(validateTemplate("{{input.whatever}}", opaque)).toEqual([])
  })
})

describe("findTemplateIssues(全图模板校验)", () => {
  it("userPrompt 缺 input. 前缀 → 报未知变量(v3 的坑)", () => {
    const issues = findTemplateIssues(
      graph({ nodes: [{ id: "a", type: "agent", config: { userPrompt: "画面:{{画面描述}}" } }] }),
    )
    expect(issues.some((i) => i.includes("画面描述"))).toBe(true)
  })

  it("引用上游没有的字段 → 报字段不存在", () => {
    const issues = findTemplateIssues(
      graph({
        nodes: [
          {
            id: "src",
            type: "agent",
            config: { jsonOutput: true, outputSchema: [{ key: "标题", type: "string", description: "" }] },
          },
          { id: "dst", type: "agent", config: { userPrompt: "{{input.画面描述}}" } },
        ],
        edges: [{ id: "e", source: "src", sourcePort: "output", target: "dst", targetPort: "input" }],
      }),
    )
    expect(issues.some((i) => i.includes("画面描述"))).toBe(true)
  })

  it("正确用 {{input.字段}}(字段存在)+ {{topic}} → 无问题", () => {
    const issues = findTemplateIssues(
      graph({
        nodes: [
          {
            id: "src",
            type: "agent",
            config: { jsonOutput: true, outputSchema: [{ key: "标题", type: "string", description: "" }] },
          },
          { id: "dst", type: "agent", config: { userPrompt: "标题 {{input.标题}} 主题 {{topic}}" } },
        ],
        edges: [{ id: "e", source: "src", sourcePort: "output", target: "dst", targetPort: "input" }],
      }),
    )
    expect(issues).toEqual([])
  })
})
