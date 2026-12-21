import { Client } from "@modelcontextprotocol/sdk/client/index.js"
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js"
import { createServer } from "node:http"
import { execFile } from "node:child_process"
import { promisify } from "node:util"
import { expect, it, vi } from "vitest"
import { prisma } from "@/lib/db"
import { GET as subscribe } from "@/app/api/projects/[projectId]/canvas/events/route"
import { POST } from "@/app/api/v1/projects/[projectId]/canvas/route"
import { POST as issue, DELETE as revoke } from "@/app/api/projects/[projectId]/canvas/tokens/route"

// 只替代网页登录会话，成员、授权、回执和 CLI 进程均使用真实实现。
const session = vi.hoisted(() => ({ user: { id: "" } }))
vi.mock("@/lib/auth", () => ({ auth: { api: { getSession: async () => session } } }))

it.runIf(process.env.RUN_CANVAS_DB === "1" && Boolean(process.env.REDIS_URL))("授权、预览、批量写入、进程冲突及撤销", async () => {
  vi.stubEnv("BETTER_AUTH_SECRET", crypto.randomUUID())
  const actor = await prisma.user.create({ data: { name: "作者", email: crypto.randomUUID() + "@example.org" } })
  session.user.id = actor.id
  const org = await prisma.organization.create({ data: { name: "测试", members: { create: { userId: actor.id } } } })
  const project = await prisma.project.create({ data: { name: "测试", createdById: actor.id, organizationId: org.id } })
  const projectId = project.id
  const ctx = { params: Promise.resolve({ projectId }) }
  // 测试服务器只转发 HTTP 请求到实际路由。
  const server = createServer(async (req, res) => {
    let body = ""
    for await (const chunk of req) body += chunk
    const request = new Request("http://localhost" + req.url, { method: req.method,
      headers: { authorization: req.headers.authorization ?? "" }, body: body || undefined })
    const response = await POST(request, ctx)
    res.writeHead(response.status)
    res.end(await response.text())
  })
  try {
    await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve))
    const address = server.address()
    if (!address || typeof address === "string") throw new Error("监听失败")
    const { token } = await (await issue(new Request("http://localhost", {
      method: "POST", body: JSON.stringify({ scopes: ["read", "edit"] }),
    }), ctx)).json()
    const headers = { authorization: "Bearer " + token }
    const url = "http://127.0.0.1:" + address.port
    const cli = (...args: string[]) => promisify(execFile)(process.execPath, ["packages/cli/opentv.mjs", ...args], {
      env: { ...process.env, OPENTV_TOKEN: token, OPENTV_PROJECT_ID: projectId, OPENTV_BASE_URL: url },
    })
    const apply = (body: object, suffix = "") => POST(new Request(url + suffix, {
      method: "POST", headers, body: JSON.stringify(body),
    }), ctx)
    const batch = { commandId: "demo", baseVersion: null, operations: [
      { op: "create_node", ref: "cover", type: "image", fields: { prompt: "晨光" } },
      { op: "create_node", ref: "clip", type: "video", fields: { duration: 5 } },
      { op: "connect", source: "$cover", target: "$clip" },
      { op: "layout", nodes: ["$cover", "$clip"], direction: "LR" },
    ] }
    expect((await POST(new Request(url, { headers }), { params: Promise.resolve({ projectId: "other" }) })).status).toBe(403)
    expect((await apply(batch, "?dryRun=true")).status).toBe(200)
    expect((await apply({ ...batch, operations: [...batch.operations, { op: "move_node", id: "missing", position: { x: 0, y: 0 } }] })).status).toBe(422)
    expect(await prisma.canvas.count({ where: { projectId } })).toBe(0)
    // 订阅就绪后再提交，确认通知对应已提交的数据库版本。
    const stream = await subscribe(new Request(url), ctx)
    const reader = stream.body!.getReader()
    const decoder = new TextDecoder()
    await reader.read()
    const result = await (await apply(batch)).json()
    try {
      let event = decoder.decode((await reader.read()).value)
      if (!event.includes("canvas.changed")) event = decoder.decode((await reader.read()).value)
      expect(event).toContain(result.version)
      expect(event).toContain("canvas.changed")
    } finally {
      await reader.cancel()
    }
    expect(await (await apply(batch)).json()).toEqual(result)
    const snapshot = JSON.parse((await cli("canvas", "describe")).stdout)
    expect(snapshot.graph.edges[0].target).toBe(result.result.refs.clip)
    const args = ["canvas", "apply", "--file"]
    const race = await Promise.allSettled(["left", "right"].map(async commandId => {
      const file = await import("node:fs/promises")
      const path = (await import("node:os")).tmpdir() + "/" + crypto.randomUUID() + ".json"
      await file.writeFile(path, JSON.stringify({ ...batch, commandId, baseVersion: snapshot.version }))
      try {
        return await cli(...args, path)
      } finally {
        await file.unlink(path)
      }
    }))
    expect(race.map(r => r.status === "fulfilled" ? 0 : r.reason.code).sort()).toEqual([0, 5])
    const latest = JSON.parse((await cli("canvas", "describe")).stdout)
    const example = (await import("@/skills/opentv-canvas/five-shots.json")).default
    const demo = await (await apply({ ...example, baseVersion: latest.version })).json()
    expect(demo.result.edges).toHaveLength(5)
    const edges = JSON.parse((await cli("edges", "list")).stdout).edges
    expect(edges.filter((edge: { source: string }) => edge.source === demo.result.refs.scene)).toHaveLength(5)
    // SDK 客户端通过独立 stdio 进程发现工具并调用真实节点。
    const mcp = new Client({ name: "canvas-test", version: "1" })
    try {
      await mcp.connect(new StdioClientTransport({ command: process.execPath, args: ["packages/mcp/server.mjs"],
        env: { OPENTV_BASE_URL: url, OPENTV_TOKEN: token, OPENTV_PROJECT_ID: projectId } }))
      expect((await mcp.listTools()).tools.map(tool => tool.name)).toContain("node_call")
      const prompt = await mcp.callTool({ name: "node_call", arguments: { id: result.result.refs.cover, name: "getPrompt" } })
      expect(JSON.stringify(prompt.content)).toContain("晨光")
    } finally {
      await mcp.close()
    }
    const grant = await prisma.canvasAccessToken.findFirstOrThrow({ where: { projectId } })
    await revoke(new Request(url + "?id=" + grant.id, { method: "DELETE" }), ctx)
    await expect(cli("whoami")).rejects.toMatchObject({ code: 3 })
  } finally {
    server.close()
    vi.unstubAllEnvs()
    await prisma.project.delete({ where: { id: projectId } })
    await prisma.organization.delete({ where: { id: org.id } })
    await prisma.user.delete({ where: { id: actor.id } })
  }
}, 20000)
