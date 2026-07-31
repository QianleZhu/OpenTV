// 工作流侧的 Agent 对话端点。
//
// 与创作侧那条(app/api/projects/[projectId]/chat)刻意**分开**:系统提示、工具面、
// 领域概念都不一样。CLAUDE.md 的铁律是两形态不为复用而耦合 —— 共用的只有底层
// 基建(AI SDK / Evolink / 凭证包装器)。
//
// v1 的工具面只有一个 propose_scenes:Agent **提议**新的段落数组,由**客户端**决定是否
// 应用到本地文档,再走和手动编辑完全相同的那条保存路径(PUT /workflow)。
// 为什么不让工具直接写库:用户此刻可能正有未保存的手改,服务端直接写会把它盖掉;
// 而且「Agent 改动」和「人手改」走同一条路径,乐观锁和撤销才有统一语义。
//
// 注意:凭证必须用 withProjectAi 包住整个 handler(不是先调个守卫函数)——
// enterWith 在被 await 的辅助函数里不会传播到调用方,这个坑仓库里已经付过代价。

import {
  convertToModelMessages,
  createUIMessageStream,
  createUIMessageStreamResponse,
  stepCountIs,
  streamText,
  tool,
  toUIMessageStream,
  type UIMessage,
} from "ai"
import { z } from "zod"
import { withProjectAi } from "@/lib/credentials/route"
import { getAgentModel } from "@/lib/ai/agent-model"
import { sceneSchema, type VideoDoc } from "@/lib/video-dsl/schema"

/// 给模型看的 DSL 说明。刻意强调「不要输出帧号」——这是 DSL 的核心纪律,
/// 模型很容易自作聪明去算时间轴。
const SYSTEM = `你是「图文视频」生产助手。用户给你一个主题或一段素材,你把它变成一支竖屏图文视频的分段脚本。

## 你产出什么
调用 propose_scenes 工具,给出有序的段落数组。每段:
- kind:cover(开场大字卡)| image(配图讲述)| quote(引述金句)
- title:该段的主文案。**短**——竖屏画面装不下长句,一般不超过 16 字
- body:辅助文案,一到两句
- narration:这段的口播文案(可选)。写了它,时长会由配音音频的实际长度决定
- durationSec:大致时长(秒)。没有 narration 时靠它,一般 3-6 秒
- transition:fade 或 cut
- id:稳定标识。**改已有段落时必须沿用原 id**,只有新增段落才生成新 id

## 硬性纪律
1. **绝对不要输出帧号、fps、像素坐标、颜色值。** 时间只用秒,样式由风格包决定,不是你的事。
2. 段落数控制在 4-8 段。图文视频节奏要快,但不能碎。
3. 文案写人话。不要「赋能」「闭环」「深度解析」这类空话,也不要堆感叹号。
4. 首段通常是 cover,承担标题职责。

## 你不产出什么
不要写 CSS、不要写 React、不要描述转场特效的实现。你只描述**内容和结构**。`

/// 工具入参:段落数组。直接复用 DSL 的 sceneSchema —— 契约只有一份,
/// 模型输出和人工编辑受同一套校验约束。
const proposeScenesInput = z.object({
  scenes: z.array(sceneSchema).min(1).max(20),
  /// 一句话说明这次改了什么,展示在对话里
  summary: z.string().default(""),
})

export const POST = withProjectAi(async (request, { projectId }) => {
  const body = (await request.json().catch(() => null)) as
    | { messages?: UIMessage[]; doc?: VideoDoc }
    | null
  const messages = body?.messages ?? []

  // 把当前文档现状喂给模型 —— 它得知道现在有哪些段落、各自的 id,才能做增量修改
  const doc = body?.doc
  const context = doc
    ? `\n\n## 当前视频文档现状\n片名:${doc.title || "(未命名)"}\n画幅:${doc.aspect}\n风格包:${doc.style}\n段落(${doc.scenes.length} 段):\n${
        doc.scenes.length === 0
          ? "(空)"
          : doc.scenes
              .map(
                (s, i) =>
                  `${i + 1}. [id=${s.id}] ${s.kind} · ${s.durationSec}s · ${s.title || "(无标题)"}`,
              )
              .join("\n")
      }`
    : ""

  // v7 的 convertToModelMessages 是异步的;ignoreIncompleteToolCalls 让上一轮被中断的
  // 工具调用不至于把这一轮整个卡死(用户中途停止是常态)。
  const modelMessages = await convertToModelMessages(messages, { ignoreIncompleteToolCalls: true })

  const stream = createUIMessageStream<UIMessage>({
    originalMessages: messages,
    onError: () => "对话出错,请重试。",
    execute: async ({ writer }) => {
      const result = streamText({
        model: getAgentModel(),
        system: SYSTEM + context,
        messages: modelMessages,
        tools: {
          propose_scenes: tool({
            description:
              "提议新的段落数组(整份替换)。修改已有段落时沿用其原 id,新增段落才生成新 id。",
            inputSchema: proposeScenesInput,
            // 服务端不落库:只把提议原样回给客户端,由用户所在页面决定是否应用。
            execute: async ({ scenes, summary }) => ({ ok: true, count: scenes.length, summary }),
          }),
        },
        // 一轮里最多两步:调一次工具 + 说一句话。防失控。
        stopWhen: stepCountIs(2),
      })

      const reader = toUIMessageStream({
        stream: result.stream,
        onError: (e) => (e instanceof Error ? e.message : String(e)),
      }).getReader()

      try {
        for (;;) {
          const { done, value } = await reader.read()
          if (done) break
          if (value.type === "error") {
            writer.write({ type: "text-start", id: "err" })
            writer.write({
              type: "text-delta",
              id: "err",
              delta: `⚠️ 生成失败:${value.errorText}`,
            })
            writer.write({ type: "text-end", id: "err" })
            return
          }
          writer.write(value)
        }
      } finally {
        reader.releaseLock()
      }
    },
  })

  // projectId 目前只用于凭证解析与权限;v1 不落聊天记录(刷新即清),
  // 等 Agent 能力定型后再决定要不要复用 ChatSession 那套持久化。
  void projectId

  return createUIMessageStreamResponse({ stream })
})
