// 规划 Agent 的聊天端点。
// GET  = 默认会话历史(UIMessage 形状,前端 useChat 直接喂)
// POST = 一轮对话:AI SDK streamText 多步工具循环,SSE 流式返回;
//        user/assistant 消息(含工具轨迹 parts)落库,刷新可回放。
// system = 平台契约 + 领域 Skill + 项目现状;工具与手动操作走完全相同的底层路径。

import { NextRequest, NextResponse } from "next/server"
import {
  convertToModelMessages,
  createUIMessageStream,
  createUIMessageStreamResponse,
  stepCountIs,
  streamText,
  toUIMessageStream,
  type UIMessage,
} from "ai"
import { auth } from "@/lib/auth"
import { prisma } from "@/lib/db"
import { findAccessibleProject } from "@/lib/workflow/project-access"
import { resolveActiveOrganization } from "@/lib/active-org"
import { getAgentModel } from "@/lib/ai/agent-model"
import { chatModelReasoning } from "@/lib/ai/model-registry"
import {
  getOrCreateDefaultSession,
  findSession,
  autoTitleSession,
  appendMessage,
  listMessages,
  setSessionSkill,
} from "@/lib/chat/store"
import { buildAgentTools } from "@/lib/agent/tools"
import { getAgentConfig } from "@/lib/agent/config-store"
import { assembleSystemPrompt } from "@/lib/agent/system-prompt"
import { buildProjectSummary } from "@/lib/agent/project-summary"
import { getSkill } from "@/lib/agent/skills"
import { filmSkill } from "@/lib/agent/skills/film"
import { listPromptSkills, getPromptSkill } from "@/lib/skills/store"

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
    | {
        messages?: UIMessage[]
        model?: string
        thinking?: boolean
        sessionId?: string
        type?: string
        /// 本轮用「/」引用的技巧 id(直接取全文塞进 system)
        referencedSkillIds?: string[]
      }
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

  // 类型(type)由前端手选(已删意图识别):新选覆盖并落库锁定;未带则复用会话已锁的 type,兜底微电影。
  const selectedType = typeof body?.type === "string" ? body.type.trim() : ""
  const skill = getSkill(selectedType) ?? getSkill(chat.skillId ?? "") ?? filmSkill
  if (selectedType && getSkill(selectedType) && selectedType !== chat.skillId) {
    await setSessionSkill(chat.id, selectedType, prisma).catch((error) =>
      console.error("锁定会话类型失败:", error),
    )
  }

  // 技巧库现为工作区(组织)级:按活跃工作区取本 Agent 勾选启用的技巧(元数据进 system,全文经 read_skill 按需取)
  const organizationId = await resolveActiveOrganization(
    { userId: session.user.id, activeOrganizationId: session.session.activeOrganizationId },
    prisma,
  )
  const enabledSkills =
    organizationId && config.enabledSkillIds.length > 0
      ? (await listPromptSkills(organizationId, prisma)).filter((s) =>
          config.enabledSkillIds.includes(s.id),
        )
      : []
  const promptSkillMeta = enabledSkills.map((s) => ({
    id: s.id,
    name: s.name,
    whenToUse: s.whenToUse,
    description: s.description,
  }))

  // 本轮「/」引用的技巧:按 id 取全文(工作区级),直接进 system(区别于渐进披露)
  const referencedIds = Array.isArray(body?.referencedSkillIds)
    ? body.referencedSkillIds.filter((x): x is string => typeof x === "string")
    : []
  const referencedSkills =
    organizationId && referencedIds.length > 0
      ? (await Promise.all(referencedIds.map((id) => getPromptSkill(organizationId, id, prisma))))
          .filter((s): s is NonNullable<typeof s> => !!s)
          .map((s) => ({ name: s.name, body: s.body }))
      : []

  // system 装配:领域包(概览 + 规范清单)+ 技巧库清单 + 本轮引用技巧全文 + 创作者自定指令 + 项目现状
  const projectSummary = await buildProjectSummary(projectId, prisma)
  const system = assembleSystemPrompt({
    skill,
    projectSummary,
    instructions: config.instructions,
    promptSkills: promptSkillMeta,
    referencedSkills,
  })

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

  const modelMessages = await convertToModelMessages(messages)
  const runStreamText = () =>
    streamText({
      model: getAgentModel(body?.model, { thinking }),
      system,
      messages: modelMessages,
      tools: buildAgentTools({
        projectId,
        userId: session.user.id,
        skill,
        enabledTools: config.tools,
        promptSkills: promptSkillMeta,
        readSkillBody: (id) =>
          organizationId
            ? getPromptSkill(organizationId, id, prisma).then((s) => s?.body ?? null)
            : Promise.resolve(null),
      }),
      // 一轮内最多调几次工具(可在 Agent 配置里改);防失控
      stopWhen: stepCountIs(config.maxTurns),
      // 关掉 SDK 静默重试,自己控制以便把「正在重试」反馈给前端
      maxRetries: 0,
      ...(useTemperature ? { temperature: config.temperature } : {}),
    })

  const MAX_ATTEMPTS = 3

  // 自控重试的流式收口:每次尝试把结果流转成 UI chunk 逐块转写到 writer。
  // 产出任何内容前遇错(多为连接超时)→ 写一条 transient 状态(前端提示「正在重试」)并退避重试;
  // 重试用尽 / 已产出后中断 → 收成一条错误文本(正常消息 part,随 onEnd 落库,刷新可见)。
  const stream = createUIMessageStream<UIMessage>({
    originalMessages: messages,
    onError: () => "对话出错,请重试。",
    onEnd: ({ responseMessage }) => {
      if (responseMessage.parts.length === 0) return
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
    execute: async ({ writer }) => {
      const writeErrorText = (text: string) => {
        writer.write({ type: "text-start", id: "agent-error" })
        writer.write({ type: "text-delta", id: "agent-error", delta: text })
        writer.write({ type: "text-end", id: "agent-error" })
      }
      try {
        for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
          const result = runStreamText()
          const reader = toUIMessageStream({
            stream: result.stream,
            sendReasoning: true,
            onError: (e) => (e instanceof Error ? e.message : String(e)),
          }).getReader()
          let produced = false
          let errorText: string | null = null
          try {
            for (;;) {
              const { done, value } = await reader.read()
              if (done) break
              if (value.type === "error") {
                errorText = value.errorText
                break
              }
              writer.write(value)
              if (
                value.type === "text-delta" ||
                value.type === "reasoning-delta" ||
                value.type.startsWith("tool-")
              ) {
                produced = true
              }
            }
          } finally {
            reader.releaseLock()
          }
          if (!errorText) return // 成功

          console.error(`聊天流第 ${attempt} 次失败:`, errorText)
          if (!produced && attempt < MAX_ATTEMPTS) {
            // 连接级失败、尚无输出 → 可安全重试;给前端一个可见的 transient 状态(不入库)
            writer.write({
              type: "data-agent-status",
              id: `agent-status-${attempt}`,
              data: { kind: "retrying", attempt: attempt + 1, max: MAX_ATTEMPTS },
              transient: true,
            })
            await new Promise((r) => setTimeout(r, 700 * attempt))
            continue
          }
          // 重试用尽,或已产出部分内容后中断
          writeErrorText(
            produced
              ? "\n\n⚠️ 生成中断:与模型服务的连接出错,请重试。"
              : "⚠️ 连不上模型服务(网络或供应商超时,已重试多次)。请检查网络 / 代理后重试。",
          )
          return
        }
      } catch (error) {
        console.error("聊天流处理出错:", error)
        writeErrorText("⚠️ 对话出错,请重试。")
      }
    },
  })
  return createUIMessageStreamResponse({ stream })
}
