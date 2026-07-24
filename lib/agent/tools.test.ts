import { describe, expect, it } from "vitest"
import { buildAgentTools, type AgentToolDeps } from "./tools"
import { filmSkill } from "./skills/film"

/// 最小 deps:创作对话顾问只有 plan_todos + read_skill_resource(领域规范)+ read_skill(技巧库)。
/// skill 复用 filmSkill 但把首个 resource 的 load 换成可控常量,避免依赖真实文件读取。
function fakeDeps(over: Partial<AgentToolDeps> = {}): AgentToolDeps {
  return {
    projectId: "p1",
    userId: "u1",
    skill: { ...filmSkill, resources: [{ ...filmSkill.resources[0], load: async () => "规范一的全文" }] },
    promptSkills: [{ id: "s1", name: "技巧一", description: "怎么写" }],
    readSkillBody: async (id) => (id === "s1" ? "技巧一的全文" : null),
    ...over,
  }
}

const call = async (tools: Record<string, unknown>, name: string, input: unknown) => {
  const tool = tools[name] as { execute: (input: unknown, opts: unknown) => Promise<unknown> }
  return tool.execute(input, { toolCallId: "t1", messages: [] })
}

describe("agent tools", () => {
  it("默认暴露 plan_todos + read_skill_resource + read_skill", () => {
    const tools = buildAgentTools(fakeDeps())
    expect(Object.keys(tools).sort()).toEqual(["plan_todos", "read_skill", "read_skill_resource"])
  })

  it("plan_todos:原样回显清单", async () => {
    const tools = buildAgentTools(fakeDeps())
    const out = (await call(tools, "plan_todos", {
      todos: [{ content: "写剧本", status: "in_progress" }],
    })) as { ok: boolean; todos: { content: string }[] }
    expect(out.ok).toBe(true)
    expect(out.todos[0].content).toBe("写剧本")
  })

  it("read_skill:命中取全文;未启用/不存在则失败", async () => {
    const tools = buildAgentTools(fakeDeps())
    const ok = (await call(tools, "read_skill", { id: "s1" })) as { ok: boolean; content?: string }
    expect(ok.ok).toBe(true)
    expect(ok.content).toContain("技巧一的全文")
    const no = (await call(tools, "read_skill", { id: "nope" })) as { ok: boolean }
    expect(no.ok).toBe(false)
  })

  it("read_skill_resource:命中取全文;不存在则失败", async () => {
    const tools = buildAgentTools(fakeDeps())
    const rid = filmSkill.resources[0].id
    const ok = (await call(tools, "read_skill_resource", { id: rid })) as { ok: boolean; content?: string }
    expect(ok.ok).toBe(true)
    expect(ok.content).toBe("规范一的全文")
    const no = (await call(tools, "read_skill_resource", { id: "__nope__" })) as { ok: boolean }
    expect(no.ok).toBe(false)
  })

  it("enabledTools 过滤可开关工具(plan_todos);基础设施工具恒开", () => {
    const tools = buildAgentTools(fakeDeps({ enabledTools: [] }))
    expect("plan_todos" in tools).toBe(false)
    expect("read_skill" in tools).toBe(true)
    expect("read_skill_resource" in tools).toBe(true)
  })

  it("无技巧 → 不挂 read_skill;无领域包 → 不挂 read_skill_resource", () => {
    const t1 = buildAgentTools(fakeDeps({ promptSkills: [], readSkillBody: undefined }))
    expect("read_skill" in t1).toBe(false)
    expect("read_skill_resource" in t1).toBe(true)
    const t2 = buildAgentTools(fakeDeps({ skill: null }))
    expect("read_skill_resource" in t2).toBe(false)
  })
})
