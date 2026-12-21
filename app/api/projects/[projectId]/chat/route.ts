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
import { prisma } from "@/lib/db"
import { withProjectAi } from "@/lib/credentials/route"
import { requireProjectAccess } from "@/lib/projects/access"
import { getAgentModel, getAgentWebSearchTools } from "@/lib/ai/agent-model"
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
import { getPromptBody } from "@/lib/prompts/store"
import { getPromptSkill, listPromptSkills } from "@/lib/skills/store"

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
  const { projectId } = await params
  // 读历史消息不调 AI:用普通守卫,别因为没配 key 就连聊天记录都看不到
  const gate = await requireProjectAccess(request, projectId)
  if (!gate.ok) return gate.response
  const { session } = gate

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

export const POST = withProjectAi(async (request, { projectId, session, organizationId }) => {
  const body = (await request.json().catch(() => null)) as
    | {
        mode?: string
        messages?: UIMessage[]
        model?: string
        thinking?: boolean
        sessionId?: string
        /// 本轮用「/」引用的技巧 id(直接取全文塞进 system)
        referencedSkillIds?: string[]
        /// 用户引用的画布节点快照(前端序列化;长度截断防撑爆 system)
        nodeContext?: string
      }
    | null
  const messages = body?.messages
  if (!Array.isArray(messages) || messages.length === 0) {
    return NextResponse.json({ error: "消息不能为空" }, { status: 400 })
  }

  // 显式会话失效时拒绝写入，防止工具结果串入默认对话。
  const chat = body?.sessionId ? await findSession(body.sessionId, projectId, prisma)
    : await getOrCreateDefaultSession(projectId, session.user.id, prisma)
  if (!chat) return NextResponse.json({ error: "会话不存在" }, { status: 404 })
  const interactive = body?.mode === "agent" || body?.mode === "plan"

  // 持久化本轮 user 消息(历史消息此前已落库,只存最后一条),并在标题仍为默认时据首条消息自动命名
  const lastUser = [...messages].reverse().find((m) => m.role === "user")
  if (lastUser && !interactive) {
    const userText = textOf(lastUser)
    await appendMessage(
      { sessionId: chat.id, role: "user", content: userText, parts: lastUser.parts },
      prisma,
    )
    await autoTitleSession(chat.id, chat.title, userText, prisma)
  }

  // Agent 配置(每人每项目):自定义指令 / 温度 / 最大轮次 / 可用工具
  const config = await getAgentConfig(projectId, session.user.id)

  // 技巧跟随项目所属组织，切换工作区不改变已打开画布的引用。
  const referencedIds = Array.isArray(body?.referencedSkillIds)
    ? body.referencedSkillIds.filter((x): x is string => typeof x === "string")
    : []
  const referencedSkills =
    organizationId && referencedIds.length > 0
      ? (await Promise.all(referencedIds.map((id) => getPromptSkill(organizationId, id, prisma))))
          .filter((s): s is NonNullable<typeof s> => !!s)
          .map((s) => ({ name: s.name, body: s.body }))
      : []

  // 技巧库目录(渐进披露):只注入元数据,全文由 Agent 用 read_skill 按需取
  const skillCatalog = organizationId ? await listPromptSkills(organizationId, prisma) : []

  // system 装配:平台契约 + 节点快照 + 本轮引用技巧全文 + 技巧库目录 + 自定指令
  const system = assembleSystemPrompt({
    base: await getPromptBody("canvas.agent.system"),
    instructions: config.instructions,
    referencedSkills,
    skillCatalog,
    nodeContext: typeof body?.nodeContext === "string" ? body.nodeContext.slice(0, 6000) : undefined,
  })

  // 模型选择:前端传模型注册表中的规范 ID;getAgentModel 内部
  // 按模型族分派到对应原生 SDK。思考开关仅对 reasoning=optional 的模型下发 thinking;
  // 思考内容由各族 SDK 映射为 reasoning parts,下面 sendReasoning 随流下发,前端折叠展示。
  const thinking =
    chatModelReasoning(body?.model) === "optional"
      ? body?.thinking === false
        ? "disabled"
        : "enabled"
      : undefined

  // 思考模式使用供应商默认采样参数。
  const useTemperature = config.temperature !== 1 && thinking !== "enabled"

  // 联网:两道门都要过 —— 用户在配置里开了「联网搜索」,且这个模型真支持
  // 联网工具由 Gemini 原生端点执行，这里与项目自己的工具一并交给 SDK。
  const wantSearch = config.tools.includes("web_search")
  const searchTools = getAgentWebSearchTools(body?.model, wantSearch)
  const searchOn = Object.keys(searchTools).length > 0

  // ignoreIncompleteToolCalls:客户端工具(update_node)的结果在流结束后才由画布补上,
  // 落库的 assistant 消息会带「无结果的工具调用」;刷新后历史回放若不剔除会抛
  // AI_MissingToolResultsError(与网络无关的确定性失败)。
  //
  // 走 Responses 口时**把历史里携带供应商 item id 的东西全剥掉**。
  // 那条协议要求 input 里每个 item 的 id 唯一,而多步工具循环会把同一个输出项
  // 存进好几条 assistant 消息(每一步各落一条),回放时同一个 id 就出现多次 → 400
  //(Duplicate item found with id …)。踩过两种:推理项 rs_…、正文项 msg_…,
  // 都挂在 part 的 providerMetadata.openai.itemId 上。
  // 没有 id 的 item 不可能「重复」,所以剥掉是彻底的修法,而不是逐个 id 去重。
  // 历史消息可能来自旧协议，保留 SDK 在多轮工具调用中需要的非 OpenAI 元数据。
  const historyForModel = searchOn ? messages.map(stripProviderItemIds) : messages
  const modelMessages = await convertToModelMessages(historyForModel, {
    ignoreIncompleteToolCalls: true,
  })

  if (interactive) {
    const { runCanvas } = await import("@/lib/agent/runtime/canvas")
    return runCanvas({
      projectId, sessionId: chat.id, userId: session.user.id, body, messages, history: modelMessages,
      enabled: config.tools, maxTurns: config.maxTurns, prompt: lastUser ? textOf(lastUser) : "",
      model: getAgentModel(body.model, { thinking, webSearch: searchOn }), modelId: body.model ?? config.model ?? "default",
      system, search: searchTools, temperature: useTemperature ? config.temperature : undefined,
    })
  }

  // 聊天模式只提供非写入工具，生成和画布提交不在其权限内。
  const runStreamText = () =>
    streamText({
      model: getAgentModel(body?.model, { thinking, webSearch: searchOn }),
      system,
      messages: modelMessages,
      tools: { ...buildAgentTools({ enabledTools: config.tools.filter(t => t !== "update_node"), organizationId }), ...searchTools },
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
          // 抓住原始错误对象:光有 message 判断不了「该不该重试」。
          // 供应商的 4xx 是**确定性**失败(请求本身不合法),同一份 payload 重试必然再失败 ——
          // 白等三轮,还会把「请求不合法」误报成「连不上模型服务」
          let rawError: unknown = null
          const reader = toUIMessageStream({
            stream: result.stream,
            sendReasoning: true,
            onError: (e) => {
              rawError = e
              return e instanceof Error ? e.message : String(e)
            },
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

          // 确定性失败(4xx / SDK 明说不可重试)→ 立刻停,把真实原因给用户。
          // 重试只对连接级抖动有意义
          if (isDeterministicFailure(rawError)) {
            writeErrorText(`⚠️ 请求被模型服务拒绝(不会自动重试):${errorText}`)
            return
          }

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
})

/// 剥掉一条消息里所有「带供应商 item id」的痕迹,供 Responses 口用。
///
/// 做两件事:
///   ① 丢掉推理 part —— 它带 rs_… id,而历史推理对回答本来也没必要
///      (本轮的推理由 SDK 在请求内部自己管)
///   ② 其余 part 去掉 providerMetadata —— 正文 part 的 msg_… id 就在
///      providerMetadata.openai.itemId 里
///
/// 为什么整个剥而不是按 id 去重:去重要求我们准确知道「哪些 id 算重复」,
/// 而这套 id 是供应商私有的、种类还会变(已经踩过 rs_ 和 msg_ 两种)。
/// 没有 id 的 item 不可能重复 —— 这是不依赖 id 种类的修法。
function stripProviderItemIds(m: UIMessage): UIMessage {
  return {
    ...m,
    parts: m.parts
      .filter((p) => p.type !== "reasoning")
      .map((p) => {
        if (!("providerMetadata" in p) || !p.providerMetadata) return p
        // 浅拷贝后 delete,而不是解构 —— 解构会留下一个用不到的变量(lint 会叫)
        const copy = { ...p } as Record<string, unknown>
        delete copy.providerMetadata
        return copy as typeof p
      }),
  }
}

/// 这个错误是不是「重试也没用」。供应商 4xx = 请求本身不合法(参数错、item 重复、
/// 内容被拒…),同一份 payload 再发一百次也是同样结果。
/// 注意 429 例外:那是限流,等一下确实可能过
function isDeterministicFailure(e: unknown): boolean {
  if (!e || typeof e !== "object") return false
  const err = e as { statusCode?: number; isRetryable?: boolean }
  if (err.isRetryable === false && typeof err.statusCode === "number") {
    return err.statusCode >= 400 && err.statusCode < 500 && err.statusCode !== 429
  }
  return false
}
