// 规划 Agent 的聊天端点。
// GET  = 默认会话历史(UIMessage 形状,前端 useChat 直接喂)
// POST = 一轮对话:AI SDK streamText 多步工具循环,SSE 流式返回;
//        user/assistant 消息(含工具轨迹 parts)落库,刷新可回放。
// system = 平台契约 + 领域 Skill + 项目现状;工具与手动操作走完全相同的底层路径。

import { NextRequest, NextResponse } from "next/server"
import {
  convertToModelMessages,
  createUIMessageStreamResponse,
  stepCountIs,
  streamText,
  toUIMessageStream,
  type UIMessage,
} from "ai"
import { auth } from "@/lib/auth"
import { prisma } from "@/lib/db"
import { findAccessibleProject } from "@/lib/workflow/project-access"
import { getAgentModel } from "@/lib/ai/agent-model"
import { chatModelReasoning } from "@/lib/ai/model-registry"
import {
  getOrCreateDefaultSession,
  findSession,
  autoTitleSession,
  appendMessage,
  listMessages,
} from "@/lib/chat/store"
import { buildAgentTools } from "@/lib/agent/tools"
import { getAgentConfig } from "@/lib/agent/config-store"
import { assembleSystemPrompt } from "@/lib/agent/system-prompt"
import { buildProjectSummary } from "@/lib/agent/project-summary"
import { pickSkill } from "@/lib/agent/intent"
import { triggerWorkflowRun } from "@/lib/workflow/trigger-run"

/// UIMessage 的纯文本投影(落库的 content 字段,检索/降级展示用)
function textOf(message: UIMessage): string {
  return message.parts
    .filter((part): part is { type: "text"; text: string } => part.type === "text")
    .map((part) => part.text)
    .join("\n")
}

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ projectId: string }> },
) {
  const session = await auth.api.getSession({ headers: request.headers })
  if (!session) return NextResponse.json({ error: "未登录" }, { status: 401 })

  const { projectId } = await params
  const project = await findAccessibleProject(projectId, session.user.id)
  if (!project) return NextResponse.json({ error: "项目不存在或无权访问" }, { status: 404 })

  // sessionId 指定则加载该会话(校验属于本项目);缺省/无效回落到默认(最近)会话
  const wanted = request.nextUrl.searchParams.get("sessionId")
  const chat =
    (wanted ? await findSession(wanted, projectId, prisma) : null) ??
    (await getOrCreateDefaultSession(projectId, session.user.id, prisma))
  const rows = await listMessages(chat.id, prisma)
  const messages = rows.map((row) => ({
    id: row.id,
    role: row.role,
    parts: Array.isArray(row.parts) ? row.parts : [{ type: "text", text: row.content }],
  }))
  return NextResponse.json(
    { sessionId: chat.id, messages },
    { headers: { "Cache-Control": "private, no-store" } },
  )
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ projectId: string }> },
) {
  const session = await auth.api.getSession({ headers: request.headers })
  if (!session) return NextResponse.json({ error: "未登录" }, { status: 401 })

  const { projectId } = await params
  const project = await findAccessibleProject(projectId, session.user.id)
  if (!project) return NextResponse.json({ error: "项目不存在或无权访问" }, { status: 404 })

  const body = (await request.json().catch(() => null)) as
    | { messages?: UIMessage[]; model?: string; thinking?: boolean; sessionId?: string }
    | null
  const messages = body?.messages
  if (!Array.isArray(messages) || messages.length === 0) {
    return NextResponse.json({ error: "消息不能为空" }, { status: 400 })
  }

  // sessionId 指定则写入该会话(校验属于本项目);缺省/无效回落到默认会话
  const chat =
    (body?.sessionId ? await findSession(body.sessionId, projectId, prisma) : null) ??
    (await getOrCreateDefaultSession(projectId, session.user.id, prisma))

  // 持久化本轮 user 消息(历史消息此前已落库,只存最后一条),并在标题仍为默认时据首条消息自动命名
  const lastUser = [...messages].reverse().find((m) => m.role === "user")
  if (lastUser) {
    const userText = textOf(lastUser)
    await appendMessage(
      { sessionId: chat.id, role: "user", content: userText, parts: lastUser.parts },
      prisma,
    )
    await autoTitleSession(chat.id, chat.title, userText, prisma)
  }

  // Agent 配置(每人每项目):自定义指令 / 温度 / 最大轮次 / 可用工具
  const config = await getAgentConfig(projectId, session.user.id)

  // system 装配:Skill(按最后一条用户消息选)+ 创作者自定指令 + 项目现状
  const skill = await pickSkill(lastUser ? textOf(lastUser) : "")
  const projectSummary = await buildProjectSummary(projectId, prisma)
  const system = assembleSystemPrompt({ skill, projectSummary, instructions: config.instructions })

  // 模型选择:前端传规范 ID(gpt-5.1/claude-opus-4-8/gemini-3.1-pro…);getAgentModel 内部
  // 按模型族分派到对应原生 SDK。思考开关仅对 reasoning=optional 的模型下发 thinking;
  // 思考内容由各族 SDK 映射为 reasoning parts,下面 sendReasoning 随流下发,前端折叠展示。
  const thinking =
    chatModelReasoning(body?.model) === "optional"
      ? body?.thinking === false
        ? "disabled"
        : "enabled"
      : undefined

  // 温度仅在「非思考」时下发:思考型(尤其 Claude extended thinking)要求 temperature=1,下发自定义会 400
  const useTemperature = config.temperature !== 1 && thinking !== "enabled"

  const result = streamText({
    model: getAgentModel(body?.model, { thinking }),
    system,
    messages: await convertToModelMessages(messages),
    tools: buildAgentTools({
      projectId,
      userId: session.user.id,
      skill,
      db: prisma,
      triggerRun: triggerWorkflowRun,
      enabledTools: config.tools,
    }),
    // 一轮内最多调几次工具(可在 Agent 配置里改);防失控
    stopWhen: stepCountIs(config.maxTurns),
    ...(useTemperature ? { temperature: config.temperature } : {}),
  })

  // 新式流式收口(替代已废弃的 result.toUIMessageStreamResponse):
  // 独立 toUIMessageStream 处理 result.stream → createUIMessageStreamResponse 出响应。
  const stream = toUIMessageStream({
    stream: result.stream,
    originalMessages: messages,
    // 思考内容随流下发(reasoning parts),前端折叠展示,落库后可回放
    sendReasoning: true,
    onEnd: ({ responseMessage }) => {
      // assistant 消息(含工具轨迹 parts)落库,刷新后可完整回放
      void appendMessage(
        {
          sessionId: chat.id,
          role: "assistant",
          content: textOf(responseMessage),
          parts: responseMessage.parts,
        },
        prisma,
      ).catch((error) => console.error("聊天消息落库失败:", error))
    },
  })
  return createUIMessageStreamResponse({ stream })
}
