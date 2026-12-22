import { describe, expect, it } from "vitest"
import { REMOTE_MCP_PROMPTS, REMOTE_MCP_RESOURCES, REMOTE_MCP_TOOLS, createCanvasMcpServer } from "./mcp-server"

describe("createCanvasMcpServer", () => {
  it("暴露 36 个远端工具（全套增删改查）、3 个只读资源与 2 个提示词模板，不包含本地上传 asset_import", () => {
    expect(REMOTE_MCP_TOOLS).toHaveLength(36)
    expect(REMOTE_MCP_RESOURCES).toHaveLength(3)
    expect(REMOTE_MCP_PROMPTS).toHaveLength(2)
    expect(REMOTE_MCP_TOOLS).toEqual(expect.arrayContaining([
      "project_update",
      "node_create",
      "node_update",
      "node_move",
      "node_delete",
      "edge_connect",
      "edge_delete",
      "storyboard_get",
      "storyboard_update_shot",
      "storyboard_add_asset",
      "storyboard_update_asset",
      "storyboard_delete_asset",
      "asset_delete",
      "skill_create",
      "skill_update",
      "skill_delete",
    ]))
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
