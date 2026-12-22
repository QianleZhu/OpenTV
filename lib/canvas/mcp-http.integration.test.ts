import { createServer } from "node:http"
import { Client } from "@modelcontextprotocol/sdk/client/index.js"
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js"
import { expect, it, vi } from "vitest"
import { GET, POST } from "@/app/api/mcp/route"
import { DELETE as revokeUser, POST as issueUser } from "@/app/api/account/tokens/route"
import { prisma } from "@/lib/db"
import { REMOTE_MCP_PROMPTS, REMOTE_MCP_TOOLS } from "./mcp-server"

const session = vi.hoisted(() => ({ user: { id: "" } }))
vi.mock("@/lib/auth", () => ({ auth: { api: { getSession: async () => session } } }))

it.runIf(process.env.RUN_CANVAS_DB === "1")("Streamable HTTP MCP 鉴权、跨项目增删查、画布读写、冲突与撤销", async () => {
  vi.stubEnv("BETTER_AUTH_SECRET", crypto.randomUUID())
  const actor = await prisma.user.create({ data: { name: "作者", email: crypto.randomUUID() + "@example.org" } })
  session.user.id = actor.id
  const org = await prisma.organization.create({ data: { name: "测试", members: { create: { userId: actor.id } } } })
  const project = await prisma.project.create({ data: { name: "测试", createdById: actor.id, organizationId: org.id } })
  const projectId = project.id

  const server = createServer(async (req, res) => {
    const chunks: Buffer[] = []
    for await (const chunk of req) chunks.push(chunk)
    const body = Buffer.concat(chunks)
    const headers = new Headers()
    for (const [k, v] of Object.entries(req.headers)) {
      if (typeof v === "string") headers.set(k, v)
      else if (Array.isArray(v)) headers.set(k, v.join(", "))
    }
    const request = new Request("http://127.0.0.1" + req.url, {
      method: req.method,
      headers,
      body: req.method === "GET" || req.method === "HEAD" ? undefined : body,
    })
    const response = req.method === "GET" ? await GET() : await POST(request)
    res.writeHead(response.status, Object.fromEntries(response.headers.entries()))
    res.end(await response.text())
  })

  try {
    await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve))
    const address = server.address()
    if (!address || typeof address === "string") throw new Error("监听失败")
    const url = new URL(`http://127.0.0.1:${address.port}/api/mcp`)

    // 未携带令牌或 GET 请求均被拒绝
    expect((await fetch(url, { method: "POST", body: "{}" })).status).toBe(401)
    expect((await fetch(url, { method: "GET" })).status).toBe(405)

    // 签发仅含 read + edit 的用户级令牌
    const { id: tokenId, token } = await (await issueUser(new Request("http://localhost", {
      method: "POST",
      body: JSON.stringify({ scopes: ["read", "edit"] }),
    }))).json()

    const mcp = new Client({ name: "remote-mcp-test", version: "1.0.0" })
    try {
      await mcp.connect(new StreamableHTTPClientTransport(url, {
        requestInit: { headers: { Authorization: "Bearer " + token } },
      }))

      // 发现全部 20 个远端工具，不含本地文件读取 asset_import
      const { tools } = await mcp.listTools()
      expect(tools.map(t => t.name).sort()).toEqual([...REMOTE_MCP_TOOLS].sort())
      expect(tools.map(t => t.name)).not.toContain("asset_import")

      // 验证只读资源（静态 + 动态模板）与提示词模板
      const { resources } = await mcp.listResources()
      expect(resources.map(r => r.uri)).toEqual(expect.arrayContaining([
        "opentv://schema/canvas-types",
        "opentv://catalog/models",
        `opentv://projects/${projectId}/canvas`,
      ]))
      const schemaRes = await mcp.readResource({ uri: "opentv://schema/canvas-types" })
      const schemaContent = schemaRes.contents[0]
      if (!("text" in schemaContent)) throw new Error("预期返回文本资源")
      expect(JSON.parse(schemaContent.text).create).toEqual(["text", "image", "video"])

      const canvasRes = await mcp.readResource({ uri: `opentv://projects/${projectId}/canvas` })
      const canvasContent = canvasRes.contents[0]
      if (!("text" in canvasContent)) throw new Error("预期返回文本资源")
      expect(JSON.parse(canvasContent.text)).toMatchObject({ projectId, version: null, edgeCount: 0, nodes: [] })

      const { prompts } = await mcp.listPrompts()
      expect(prompts.map(p => p.name).sort()).toEqual([...REMOTE_MCP_PROMPTS].sort())
      const reviewPrompt = await mcp.getPrompt({ name: "canvas_review", arguments: { projectId, goal: "检查连线" } })
      const reviewContent = reviewPrompt.messages[0].content
      if (reviewContent.type !== "text") throw new Error("预期返回文本提示词")
      expect(reviewContent.text).toContain(projectId)
      expect(reviewContent.text).toContain("检查连线")

      // 缺少 delete scope 时禁止删除项目
      const deniedDelete = await mcp.callTool({ name: "project_delete", arguments: { projectId } })
      expect(deniedDelete.isError).toBe(true)

      // 初始空画布描述
      const desc0 = JSON.parse(((await mcp.callTool({ name: "canvas_describe", arguments: { projectId } })).content as { text: string }[])[0].text)
      expect(desc0).toMatchObject({ projectId, version: null, nodes: [] })

      // 创建两个节点并连线（直接走服务端 compileCommands + submitBatch）
      const applied = await mcp.callTool({
        name: "canvas_apply",
        arguments: {
          projectId,
          commandId: "mcp-cmd-1",
          baseVersion: null,
          operations: [
            { op: "create_node", ref: "img", type: "image", fields: { title: "咖啡馆", prompt: "晨光照在木桌上" } },
            { op: "create_node", ref: "vid", type: "video", fields: { title: "第一镜", duration: 5, prompt: "缓缓推镜" } },
            { op: "connect", source: "$img", target: "$vid" },
          ],
        },
      })
      expect(applied.isError).toBeFalsy()
      const appliedData = JSON.parse((applied.content as { text: string }[])[0].text)
      expect(appliedData.result.edges).toHaveLength(1)
      const imgId = appliedData.result.refs.img

      // 重复提交同一 commandId 幂等返回原结果，不重复创建节点
      const replay = JSON.parse(((await mcp.callTool({
        name: "canvas_apply",
        arguments: {
          projectId,
          commandId: "mcp-cmd-1",
          baseVersion: null,
          operations: [{ op: "create_node", ref: "img", type: "image", fields: { title: "重复" } }],
        },
      })).content as { text: string }[])[0].text)
      expect(replay.result.refs.img).toBe(imgId)

      // 过期 baseVersion 返回结构化 isError + STALE_CONTENT
      const stale = await mcp.callTool({
        name: "canvas_apply",
        arguments: {
          projectId,
          commandId: "mcp-cmd-stale",
          baseVersion: null,
          operations: [{ op: "move_node", id: imgId, position: { x: 100, y: 100 } }],
        },
      })
      expect(stale.isError).toBe(true)
      expect((stale.content as { text: string }[])[0].text).toContain("STALE_CONTENT")

      // 节点函数发现与读取 + 画布校验 + 模型能力
      const nodePrompt = JSON.parse(((await mcp.callTool({
        name: "node_call",
        arguments: { projectId, id: imgId, name: "getPrompt" },
      })).content as { text: string }[])[0].text)
      expect(nodePrompt.prompt).toBe("晨光照在木桌上")

      const valid = JSON.parse(((await mcp.callTool({ name: "canvas_validate", arguments: { projectId } })).content as { text: string }[])[0].text)
      expect(valid.valid).toBe(true)

      const models = JSON.parse(((await mcp.callTool({ name: "model_list", arguments: {} })).content as { text: string }[])[0].text)
      expect(models.image.length).toBeGreaterThan(0)

      // 缺少 assets:read scope 时拒绝读取素材
      const deniedAsset = await mcp.callTool({ name: "asset_list", arguments: { projectId } })
      expect(deniedAsset.isError).toBe(true)
      expect((deniedAsset.content as { text: string }[])[0].text).toContain("缺少素材权限")
    } finally {
      await mcp.close()
    }

    // 撤销令牌后立刻返回 403
    await revokeUser(new Request(url.origin + "?id=" + tokenId, { method: "DELETE" }))
    expect((await fetch(url, {
      method: "POST",
      headers: { Authorization: "Bearer " + token, "Content-Type": "application/json", Accept: "application/json, text/event-stream" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
    })).status).toBe(403)

    // 含全部权限的用户令牌：验证项目/节点/连线/分镜/素材/技巧全套增删改查
    const { id: userTokenId, token: userToken } = await (await issueUser(new Request("http://localhost", {
      method: "POST",
      body: JSON.stringify({ scopes: ["read", "edit", "delete", "assets:read", "skills:read"] }),
    }))).json()
    const userMcp = new Client({ name: "user-mcp-test", version: "1.0.0" })
    let createdProjectId = ""
    const callJson = async (name: string, args: Record<string, unknown>) => {
      const res = await userMcp.callTool({ name, arguments: args })
      expect(res.isError, `${name}: ${(res.content as { text: string }[])[0].text}`).toBeFalsy()
      return JSON.parse((res.content as { text: string }[])[0].text)
    }
    try {
      await userMcp.connect(new StreamableHTTPClientTransport(url, {
        requestInit: { headers: { Authorization: "Bearer " + userToken } },
      }))
      const created = await callJson("project_create", { name: "MCP新建画布" })
      createdProjectId = created.id
      expect(created.name).toBe("MCP新建画布")

      const renamed = await callJson("project_update", { projectId: createdProjectId, name: "MCP重命名画布" })
      expect(renamed.name).toBe("MCP重命名画布")

      const listed = await callJson("project_list", {})
      expect(listed.items.map((p: { id: string }) => p.id)).toEqual(expect.arrayContaining([projectId, createdProjectId]))

      const info = await callJson("project_get", { projectId: createdProjectId })
      expect(info.name).toBe("MCP重命名画布")

      // 节点与连线增删改查
      const n1 = await callJson("node_create", { projectId: createdProjectId, type: "image", fields: { title: "首图", prompt: "晨光" } })
      const n2 = await callJson("node_create", { projectId: createdProjectId, type: "video", fields: { title: "镜头", duration: 5 } })
      const n1Id = n1.result.nodes[0]
      const n2Id = n2.result.nodes[0]
      await callJson("node_update", { projectId: createdProjectId, id: n1Id, fields: { prompt: "暮色" } })
      await callJson("node_move", { projectId: createdProjectId, id: n1Id, x: 120, y: 240 })
      const connected = await callJson("edge_connect", { projectId: createdProjectId, source: n1Id, target: n2Id })
      const edgeId = connected.result.edges[0]
      expect(edgeId).toBeTruthy()
      await callJson("edge_delete", { projectId: createdProjectId, id: edgeId })
      await callJson("node_delete", { projectId: createdProjectId, id: n2Id })

      // 分镜记录增删改查
      const sbNodeId = "script-1"
      await prisma.storyboard.create({
        data: {
          projectId: createdProjectId,
          nodeId: sbNodeId,
          story: "测试故事",
          shots: [{ id: "s1", scene: "咖啡馆", imagePrompt: "初始" }],
          assets: [],
        },
      })
      const sb = await callJson("storyboard_get", { projectId: createdProjectId, scriptNodeId: sbNodeId })
      expect(sb.story).toBe("测试故事")
      const addedAsset = await callJson("storyboard_add_asset", {
        projectId: createdProjectId,
        scriptNodeId: sbNodeId,
        asset: { kind: "character", name: "林默", description: "主角" },
      })
      await callJson("storyboard_update_asset", {
        projectId: createdProjectId,
        scriptNodeId: sbNodeId,
        assetId: addedAsset.asset.id,
        patch: { description: "主角更新" },
      })
      await callJson("storyboard_update_shot", {
        projectId: createdProjectId,
        scriptNodeId: sbNodeId,
        shotId: "s1",
        patch: { imagePrompt: "更新后的提示词" },
      })
      await callJson("storyboard_delete_asset", {
        projectId: createdProjectId,
        scriptNodeId: sbNodeId,
        assetId: addedAsset.asset.id,
      })

      // 素材软删除
      const asset = await prisma.asset.create({
        data: { projectId: createdProjectId, createdById: actor.id, kind: "image", url: "https://example.org/a.png", storageKey: "test/a.png", source: "canvas" },
      })
      const deletedAsset = await callJson("asset_delete", { projectId: createdProjectId, id: asset.id })
      expect(deletedAsset.ok).toBe(true)

      // 技巧库增删改查（无需传 projectId）
      const sk = await callJson("skill_create", { name: "测试技巧", body: "内容 v1", description: "描述" })
      expect(sk.id).toBeTruthy()
      await callJson("skill_update", { id: sk.id, body: "内容 v2" })
      const skRead = await callJson("skill_read", { id: sk.id })
      expect(skRead.items[0].body).toBe("内容 v2")
      await callJson("skill_delete", { id: sk.id })

      const deleted = await callJson("project_delete", { projectId: createdProjectId })
      expect(deleted.ok).toBe(true)

      const afterDelete = await callJson("project_list", {})
      expect(afterDelete.items.map((p: { id: string }) => p.id)).not.toContain(createdProjectId)
    } finally {
      await userMcp.close()
      await revokeUser(new Request(url.origin + "?id=" + userTokenId, { method: "DELETE" }))
      if (createdProjectId) await prisma.project.deleteMany({ where: { id: createdProjectId } })
    }
  } finally {
    server.close()
    vi.unstubAllEnvs()
    await prisma.project.delete({ where: { id: projectId } })
    await prisma.organization.delete({ where: { id: org.id } })
    await prisma.user.delete({ where: { id: actor.id } })
  }
}, 20000)
