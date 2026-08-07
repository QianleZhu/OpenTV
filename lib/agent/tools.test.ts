import { describe, expect, it } from "vitest"
import { buildAgentTools } from "./tools"

const call = async (tools: Record<string, unknown>, name: string, input: unknown) => {
  const tool = tools[name] as { execute: (input: unknown, opts: unknown) => Promise<unknown> }
  return tool.execute(input, { toolCallId: "t1", messages: [] })
}

describe("agent tools", () => {
  it("默认暴露 update_node(节点引用写回,客户端执行)+ plan_todos + self_check;无 org 则无 read_skill", () => {
    expect(Object.keys(buildAgentTools({}))).toEqual(["update_node", "plan_todos", "self_check"])
  })

  it("提供 organizationId 时暴露 read_skill(渐进披露)", () => {
    const names = Object.keys(buildAgentTools({ organizationId: "org1" }))
    expect(names).toContain("read_skill")
    expect(names).toContain("update_node")
    expect(names).toContain("plan_todos")
  })

  it("update_node 是客户端工具:无 execute(由画布侧执行并回传结果)", () => {
    const tools = buildAgentTools({}) as Record<string, { execute?: unknown }>
    expect(tools.update_node.execute).toBeUndefined()
  })

  it("plan_todos:原样回显清单", async () => {
    const tools = buildAgentTools({})
    const out = (await call(tools, "plan_todos", {
      todos: [{ content: "写剧本", status: "in_progress" }],
    })) as { ok: boolean; todos: { content: string }[] }
    expect(out.ok).toBe(true)
    expect(out.todos[0].content).toBe("写剧本")
  })

  it("enabledTools 过滤:基础设施工具(update_node/read_skill)常开,不受用户开关影响", () => {
    expect(Object.keys(buildAgentTools({ enabledTools: [] }))).toEqual(["update_node"])
    expect(Object.keys(buildAgentTools({ enabledTools: ["plan_todos"] }))).toEqual([
      "update_node",
      "plan_todos",
    ])
    expect(Object.keys(buildAgentTools({ enabledTools: [], organizationId: "org1" }))).toEqual([
      "read_skill",
      "update_node",
    ])
  })
})
