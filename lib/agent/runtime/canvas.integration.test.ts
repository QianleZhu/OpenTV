import { expect, it, vi } from "vitest"
import { MockLanguageModelV3 } from "ai/test"
import { simulateReadableStream } from "ai"
import { prisma } from "@/lib/db"
import { compactWorkingHistory } from "../models/platform"
import { runCanvas } from "./canvas"
import { permitted } from "../tools/canvas"

import { GET } from "@/app/api/projects/[projectId]/chat/run/route"

const viewer = vi.hoisted(() => ({ id: "" }))
vi.mock("@/lib/auth", () => ({ auth: { api: { getSession: async () => ({ user: viewer }) } } }))

it("规划无写权，引用模式逐项检查端点与删除，整画布允许放入项目素材", () => {
  const run = { mode: "agent", scope: "refs", refs: ["a"] }
  expect(permitted(run, [{ op: "connect", source: "a", target: "b" }])).toBe(false)
  expect(permitted({ ...run, scope: "canvas" }, [{ op: "delete_node", id: "a" }])).toBe(false)
  expect(permitted({ ...run, scope: "canvas" }, [{ op: "create_node", ref: "img", type: "image", assetId: "asset_1", fields: {} }])).toBe(true)
  expect(permitted({ ...run, mode: "plan" }, [{ op: "update_node", id: "a", fields: { title: "改" } }])).toBe(false)
})

it("长任务工作上下文压缩较早的工具大输出并保留最近消息", () => {
  const big = "x".repeat(1200)
  const history = Array.from({ length: 24 }, (_, i) =>
    i % 2 === 0
      ? { role: "user" as const, content: "消息" + i }
      : { role: "tool" as const, content: [{ type: "tool-result" as const, toolCallId: "c" + i, toolName: "canvas_read", output: { type: "text" as const, value: big } }] },
  )
  const compacted = compactWorkingHistory(history)
  const oldTool = compacted[1]
  const recentTool = compacted[23]
  expect(JSON.stringify(oldTool)).toContain("已压缩较早工具输出")
  expect(JSON.stringify(recentTool)).not.toContain("已压缩较早工具输出")
})

// 模拟模型只返回工具调用，运行时、权限、消息和命令都走真实实现。
it.runIf(process.env.RUN_CANVAS_DB === "1")("Pi 提交计划后暂停，审批只消费一次并写入节点", async () => {
  const actor = await prisma.user.create({ data: { name: "测试", email: crypto.randomUUID() + "@example.org" } })
  const org = await prisma.organization.create({ data: { name: "画布", members: { create: { userId: actor.id } } } })
  const project = await prisma.project.create({ data: { name: "测试", createdById: actor.id, organizationId: org.id } })
  const session = await prisma.chatSession.create({ data: { projectId: project.id, createdById: actor.id } })
  try {
    const calls = [
      ["submit_plan", { text: "创建一张图片" }],
      ["canvas_apply", { baseVersion: null, operations: [{ op: "create_node", ref: "a", type: "image", fields: { title: "咖啡" } }] }],
    ] as const
    let turn = 0
    const model = new MockLanguageModelV3({ doStream: async () => {
      const call = calls[turn++]
      return { stream: simulateReadableStream({ chunks: [
        ...(call ? [{ type: "tool-call" as const, toolCallId: "t" + turn, toolName: call[0], input: JSON.stringify(call[1]) }]
          : [{ type: "text-start" as const, id: "a" }, { type: "text-delta" as const, id: "a", delta: "已完成" }, { type: "text-end" as const, id: "a" }]),
        { type: "finish" as const, finishReason: { unified: call ? "tool-calls" as const : "stop" as const, raw: undefined },
          usage: { inputTokens: { total: 5, noCache: 5, cacheRead: 0, cacheWrite: 0 }, outputTokens: { total: 1, text: 1, reasoning: 0 } } },
      ] }) }
    } })
    const run = (body: object) => runCanvas({ projectId: project.id, sessionId: session.id, userId: actor.id,
      body, model, modelId: "test", prompt: "规划", messages: [], history: [{ role: "user", content: "规划" }],
      enabled: ["update_node"], system: "测试", maxTurns: 4, search: {} })
    const plan = await (await run({ mode: "plan", scope: "canvas" })).text()
    expect(plan).toContain("创建一张图片")
    expect(turn).toBe(1)
    const row = await prisma.canvasAgentRun.findFirstOrThrow({ where: { sessionId: session.id } })
    expect(row.status).toBe("waiting_approval")
    // 刷新后从项目会话恢复计划，其他用户不能通过会话编号读取。
    const request = new Request("http://localhost/run?sessionId=" + session.id)
    const context = { params: Promise.resolve({ projectId: project.id }) }
    viewer.id = crypto.randomUUID()
    expect((await GET(request, context)).status).toBe(404)
    viewer.id = actor.id
    expect(await (await GET(request, context)).json()).toMatchObject({ id: row.id, status: "waiting_approval" })
    const body = { mode: "agent", replyTo: row.id, approval: true }
    const reply = await (await run(body)).text()
    expect(reply).toContain("已保存画布修改")
    expect((await run(body)).status).toBe(409)
    expect((await prisma.canvas.findUniqueOrThrow({ where: { projectId: project.id } })).graph)
      .toMatchObject({ nodes: [{ data: { title: "咖啡" } }] })
  } finally {
    await prisma.project.delete({ where: { id: project.id } })
    await prisma.organization.delete({ where: { id: org.id } })
    await prisma.user.delete({ where: { id: actor.id } })
  }
})
