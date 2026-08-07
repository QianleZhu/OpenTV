import { describe, expect, it } from "vitest"
import { normalizeAgentConfig, ALL_AGENT_TOOL_NAMES } from "./config"

describe("normalizeAgentConfig", () => {
  // 这两条测的是**纯过滤**,所以显式声明「见过全部目录」——
  // 不声明的话会走「新工具默认开」那条路(见下一个 describe),两件事混在一起就测不清了
  it("已删的旧工具名(workflow/内容库)被过滤,只保留合法工具", () => {
    const out = normalizeAgentConfig({
      tools: ["upsert_content", "build_workflow", "run_workflow", "plan_todos"] as never,
      toolsSeen: ALL_AGENT_TOOL_NAMES,
    })
    expect(out.tools).toEqual(["plan_todos"])
  })

  it("未知工具名被过滤;tools 缺省视为全部启用", () => {
    expect(
      normalizeAgentConfig({ tools: ["__bogus__"] as never, toolsSeen: ALL_AGENT_TOOL_NAMES }).tools,
    ).toEqual([])
    expect(normalizeAgentConfig({}).tools).toEqual(ALL_AGENT_TOOL_NAMES)
  })
})

describe("工具开关的向前兼容", () => {
  it("老配置(没有 toolsSeen)里的新工具默认开 —— 否则新功能凭空消失", () => {
    // 场景:用户在只有 plan_todos 的年代保存过配置,之后我们加了 self_check / update_node。
    // 那两个不在他的 tools 里,但他从没机会对它们表态,不该被当成「关掉了」
    const c = normalizeAgentConfig({ tools: ["plan_todos"] as never })
    expect(c.tools).toContain("plan_todos")
    expect(c.tools).toContain("self_check")
    expect(c.tools).toContain("update_node")
  })

  it("带 toolsSeen 时,主动关掉的就保持关掉", () => {
    // 他见过全部目录,并且只留了 plan_todos —— 这是明确表态,要尊重
    // 用 ALL_AGENT_TOOL_NAMES 而不是写死列表:写死的话每次加新工具这条都会假失败
    //(新工具不在列表里 → 按「没见过」默认开 → 断言不符),而它测的根本不是那件事
    const c = normalizeAgentConfig({
      tools: ["plan_todos"] as never,
      toolsSeen: ALL_AGENT_TOOL_NAMES,
    })
    expect(c.tools).toEqual(["plan_todos"])
  })

  it("见过一部分目录时:关掉的保持关掉,没见过的默认开", () => {
    // 见过前两个、都关了;没见过的(update_node / web_search)按默认开
    const c = normalizeAgentConfig({
      tools: [] as never,
      toolsSeen: ["plan_todos", "self_check"] as never,
    })
    expect(c.tools).not.toContain("plan_todos")
    expect(c.tools).not.toContain("self_check")
    expect(c.tools).toContain("update_node")
    expect(c.tools).toContain("web_search")
  })

  it("规整后总是盖上当前目录的 toolsSeen(不信客户端报的)", () => {
    const c = normalizeAgentConfig({ toolsSeen: ["plan_todos"] as never })
    expect(c.toolsSeen).toEqual(ALL_AGENT_TOOL_NAMES)
  })

  it("未知工具名一律丢掉(tools 从请求体里来)", () => {
    const c = normalizeAgentConfig({
      tools: ["plan_todos", "rm_rf", ""] as never,
      toolsSeen: ALL_AGENT_TOOL_NAMES,
    })
    expect(c.tools).toEqual(["plan_todos"])
  })
})
