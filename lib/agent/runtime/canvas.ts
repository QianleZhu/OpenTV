import { Agent } from "@earendil-works/pi-agent-core"
import { createUIMessageStream, createUIMessageStreamResponse, type UIMessage } from "ai"
import { Prisma } from "@prisma/client"
import { z } from "zod"
import { prisma } from "@/lib/db"
import { appendMessage, autoTitleSession } from "@/lib/chat/store"
import { platformStream } from "../models/platform"
import { canvasTools } from "../tools/canvas"

const options = z.object({
  mode: z.enum(["plan", "agent"]), scope: z.enum(["none", "refs", "canvas"]).default("refs"),
  refs: z.array(z.string()).default([]), replyTo: z.string().optional(), approval: z.boolean().optional(),
})
const live = new Map<string, Agent>()

// 插话和停止按运行编号定位，切换会话不会改变目标。
export function controlRun(id: string, action: "stop" | "steer" | "followUp", text: string) {
  const agent = live.get(id)
  if (!agent) return false
  if (action === "stop") agent.abort()
  else agent[action]({ role: "user", content: text, timestamp: Date.now() })
  return true
}

type Params = Omit<Parameters<typeof platformStream>[0], "tools"> & {
  projectId: string; sessionId: string; userId: string; body: unknown; messages: UIMessage[]
  enabled: string[]; maxTurns: number; prompt: string
}

// 等待中的计划只允许其发起人消费一次，审批不会扩大原授权。
export async function runCanvas(params: Params) {
  const parsed = options.safeParse(params.body)
  if (!parsed.success) return Response.json({ error: "运行参数无效" }, { status: 400 })
  const { projectId, sessionId, userId, messages, prompt } = params
  const { mode, scope, refs, replyTo, approval } = parsed.data
  const run = await prisma.$transaction(async tx => {
    let frozen = { mode, scope: String(scope), refs }
    let context = ""
    if (replyTo) {
      const previous = await tx.canvasAgentRun.findFirst({ where: { id: replyTo, sessionId, userId } })
      if (!previous || !["waiting_question", "waiting_approval"].includes(previous.status)) return null
      const updated = await tx.canvasAgentRun.updateMany({ where: { id: replyTo, status: previous.status },
        data: { status: approval ? "approved" : "answered" } })
      if (!updated.count) return null
      const approved = approval && previous.status === "waiting_approval"
      frozen = { mode: approved || previous.mode === "agent" ? "agent" : "plan",
        scope: previous.scope, refs: previous.refs }
      context = (approved ? "用户已批准计划，执行前重读节点。" : "用户回复了上轮等待事项。") + JSON.stringify(previous.pending)
    }
    const row = await tx.canvasAgentRun.create({ data: { sessionId, userId, ...frozen } })
    return { ...row, context }
  }).catch(error => {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") return null
    throw error
  })
  if (!run) return Response.json({ error: "会话已有运行或本次审批已失效" }, { status: 409 })
  const runtime = canvasTools(run, projectId, params.enabled)
  const system = params.system + "\n当前模式 " + run.mode + "，编辑范围 " + run.scope + "，本轮引用 " + JSON.stringify(run.refs) +
    "。以本轮提供的工具和范围为准。先搜索画布，再按需读取完整内容。规划模式必须调用 submit_plan。不得发起媒体生成。\n" + run.context
  const { model, streamFn } = platformStream({ ...params, system, tools: runtime.tools })
  let turns = 0
  const agent = new Agent({
    streamFn, initialState: { model, systemPrompt: system, tools: runtime.tools },
    toolExecution: "sequential",
    finishTurn: async () => runtime.waiting() || ++turns >= params.maxTurns ? { action: "end" as const } : undefined,
  })
  live.set(run.id, agent)
  const stream = createUIMessageStream<UIMessage>({
    originalMessages: messages,
    execute: async ({ writer }) => {
      // 只有活跃进程续租，服务重启后客户端能识别中断。
      const heartbeat = setInterval(() => {
        void prisma.canvasAgentRun.updateMany({ where: { id: run.id, status: "running" },
          data: { updatedAt: new Date() } }).catch(console.error)
      }, 20000)
      let textId = ""
      let reasoningId = ""
      let status = "completed"
      const parts: UIMessage["parts"] = []
      // 每段文本、思考与工具结果单独封口，浏览器断线后仍可从会话读取。
      function finishReasoning() {
        if (reasoningId) writer.write({ type: "reasoning-end", id: reasoningId })
        reasoningId = ""
      }
      function finishText() {
        finishReasoning()
        if (textId) writer.write({ type: "text-end", id: textId })
        textId = ""
      }
      function reasoning(delta: string) {
        if (!delta) return
        if (!reasoningId) {
          reasoningId = crypto.randomUUID()
          writer.write({ type: "reasoning-start", id: reasoningId })
          parts.push({ type: "reasoning", text: "" })
        }
        const last = parts.at(-1)
        if (last?.type === "reasoning") last.text += delta
        writer.write({ type: "reasoning-delta", id: reasoningId, delta })
      }
      function text(delta: string) {
        finishReasoning()
        if (!textId) {
          textId = crypto.randomUUID()
          writer.write({ type: "text-start", id: textId })
          parts.push({ type: "text", text: "" })
        }
        const last = parts.at(-1)
        if (last?.type === "text") last.text += delta
        writer.write({ type: "text-delta", id: textId, delta })
      }
      writer.write({ type: "data-agent-run", data: { id: run.id, sessionId, status: "running" }, transient: true })
      agent.subscribe(event => {
        if (event.type === "message_update" && event.assistantMessageEvent.type === "thinking_delta") {
          reasoning(event.assistantMessageEvent.delta)
        }
        if (event.type === "message_update" && event.assistantMessageEvent.type === "text_delta") {
          text(event.assistantMessageEvent.delta)
        }
        if (event.type === "tool_execution_start") {
          finishText()
          writer.write({ type: "data-agent-status", data: { kind: "tool", name: event.toolName }, transient: true })
        }
        if (event.type === "tool_execution_end") {
          const output = event.result.details ?? event.result.content
          const data = { name: event.toolName, callId: event.toolCallId, runId: run.id, output, failed: event.isError }
          writer.write({ type: "data-canvas-tool", data })
          parts.push({ type: "data-canvas-tool", data })
          if (event.toolName === "canvas_apply" && !event.isError) text("已保存画布修改。\n")
          if (event.isError) text("工具执行失败：" + JSON.stringify(output) + "\n")
          if (output?.text && output.status?.startsWith("waiting_")) text(output.text)
        }
      })
      try {
        const user = messages.at(-1)
        if (user?.role === "user") {
          await appendMessage({ sessionId, role: "user", content: prompt, parts: user.parts }, prisma)
          const session = await prisma.chatSession.findUniqueOrThrow({ where: { id: sessionId } })
          await autoTitleSession(sessionId, session.title, prompt, prisma)
        }
        await agent.prompt(prompt || "请分析附件")
        const last = agent.state.messages.at(-1)
        if (last?.role === "assistant" && ["aborted", "error"].includes(last.stopReason)) {
          status = last.stopReason === "aborted" ? "cancelled" : "failed"
          text(status === "cancelled" ? "已停止。" : last.errorMessage || "请求失败")
        }
      } catch {
        status = "failed"
        text("运行中断，请重新读取画布后继续。")
      } finally {
        finishText()
        clearInterval(heartbeat)
        live.delete(run.id)
        try {
          if (parts.length) await appendMessage({ sessionId, role: "assistant",
            content: parts.map(p => p.type === "text" ? p.text : "").join(""), parts }, prisma)
        } finally {
          await prisma.canvasAgentRun.updateMany({ where: { id: run.id, status: "running" }, data: { status } })
        }
      }
    },
  })
  return createUIMessageStreamResponse({ stream })
}
