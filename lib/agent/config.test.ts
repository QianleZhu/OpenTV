import { describe, expect, it } from "vitest"
import { normalizeAgentConfig, ALL_AGENT_TOOL_NAMES } from "./config"

describe("normalizeAgentConfig", () => {
  it("已删的旧工具名(workflow/内容库)被过滤,只保留合法工具", () => {
    const out = normalizeAgentConfig({
      tools: ["upsert_content", "build_workflow", "run_workflow", "plan_todos"] as never,
    })
    expect(out.tools).toEqual(["plan_todos"])
  })

  it("未知工具名被过滤;tools 缺省视为全部启用", () => {
    expect(normalizeAgentConfig({ tools: ["__bogus__"] as never }).tools).toEqual([])
    expect(normalizeAgentConfig({}).tools).toEqual(ALL_AGENT_TOOL_NAMES)
  })
})
