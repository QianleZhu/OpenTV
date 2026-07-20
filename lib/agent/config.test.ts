import { describe, expect, it } from "vitest"
import { normalizeAgentConfig, ALL_AGENT_TOOL_NAMES } from "./config"

describe("normalizeAgentConfig", () => {
  it("旧配置里的 create_content/update_content 迁移为 upsert_content(不丢写库工具、去重)", () => {
    const out = normalizeAgentConfig({
      tools: ["create_content", "update_content", "read_content"] as never,
    })
    expect(out.tools).toContain("upsert_content")
    expect(out.tools).toContain("read_content")
    // 两个旧名合并成一个,不重复
    expect(out.tools.filter((t) => t === "upsert_content")).toHaveLength(1)
    // 旧名本身已从工具集移除
    expect(out.tools).not.toContain("create_content" as never)
  })

  it("未知工具名被过滤;tools 缺省视为全部启用", () => {
    expect(normalizeAgentConfig({ tools: ["__bogus__"] as never }).tools).toEqual([])
    expect(normalizeAgentConfig({}).tools).toEqual(ALL_AGENT_TOOL_NAMES)
  })
})
