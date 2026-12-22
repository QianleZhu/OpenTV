import { describe, expect, it } from "vitest"
import { REMOTE_MCP_TOOLS, createCanvasMcpServer } from "./mcp-server"

describe("createCanvasMcpServer", () => {
  it("暴露 20 个远端工具（4 个项目管理 + 16 个画布工具），不包含本地上传 asset_import", () => {
    expect(REMOTE_MCP_TOOLS).toHaveLength(20)
    expect(REMOTE_MCP_TOOLS).toContain("project_list")
    expect(REMOTE_MCP_TOOLS).toContain("project_create")
    expect(REMOTE_MCP_TOOLS).toContain("project_delete")
    expect(REMOTE_MCP_TOOLS).not.toContain("asset_import")
    const userServer = createCanvasMcpServer({
      tokenId: "t-user",
      userId: "u1",
      scopes: ["read", "edit", "delete"],
      boundProjectId: null,
      defaultProjectId: null,
    })
    expect(userServer).toBeDefined()
    const projectServer = createCanvasMcpServer({
      tokenId: "t-proj",
      projectId: "p1",
      organizationId: "o1",
      userId: "u1",
      scopes: ["read"],
    })
    expect(projectServer).toBeDefined()
  })
})
