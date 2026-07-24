import { describe, expect, it } from "vitest"
import { buildAgentTools } from "./tools"

const call = async (tools: Record<string, unknown>, name: string, input: unknown) => {
  const tool = tools[name] as { execute: (input: unknown, opts: unknown) => Promise<unknown> }
  return tool.execute(input, { toolCallId: "t1", messages: [] })
}

describe("agent tools", () => {
  it("默认只暴露 plan_todos(创作顾问:不搭图/不建节点/无渐进披露)", () => {
    expect(Object.keys(buildAgentTools({}))).toEqual(["plan_todos"])
  })

  it("plan_todos:原样回显清单", async () => {
    const tools = buildAgentTools({})
    const out = (await call(tools, "plan_todos", {
      todos: [{ content: "写剧本", status: "in_progress" }],
    })) as { ok: boolean; todos: { content: string }[] }
    expect(out.ok).toBe(true)
    expect(out.todos[0].content).toBe("写剧本")
  })

  it("enabledTools 过滤:空数组一个都不开;显式列出则只开列出的", () => {
    expect(Object.keys(buildAgentTools({ enabledTools: [] }))).toEqual([])
    expect(Object.keys(buildAgentTools({ enabledTools: ["plan_todos"] }))).toEqual(["plan_todos"])
  })
})
