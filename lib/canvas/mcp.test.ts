import { describe, expect, it } from "vitest"
import { REMOTE_MCP_PROMPTS, REMOTE_MCP_RESOURCES, REMOTE_MCP_TOOLS, createCanvasMcpServer } from "./mcp-server"

describe("createCanvasMcpServer", () => {
  it("暴露 20 个远端工具、3 个只读资源与 2 个提示词模板，不包含本地上传 asset_import", () => {
    expect(REMOTE_MCP_TOOLS).toHaveLength(20)
    expect(REMOTE_MCP_RESOURCES).toHaveLength(3)
    expect(REMOTE_MCP_PROMPTS).toHaveLength(2)
    expect(REMOTE_MCP_TOOLS).toContain("project_list")
    expect(REMOTE_MCP_TOOLS).toContain("project_create")
    expect(REMOTE_MCP_TOOLS).toContain("project_delete")
    expect(REMOTE_MCP_TOOLS).not.toContain("asset_import")
    const server = createCanvasMcpServer({
      tokenId: "t-user",
      userId: "u1",
      scopes: ["read", "edit", "delete"],
      defaultProjectId: null,
    })
    expect(server).toBeDefined()
  })
})
