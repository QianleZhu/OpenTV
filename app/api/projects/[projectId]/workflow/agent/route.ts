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
const SYSTEM = `你是代入式故事视频的编辑助手。用户已经有一份剧本(见下方现状),你帮他**局部微调**。

## 你产出什么
调用 propose_scenes 工具,给出**完整的**幕数组(整份替换)。每一幕:
- kind:hook(开场钩子大字,只有第一幕是)| story(插画 + 旁白)
- headline:hook 幕的大字文案。story 幕留空字符串
- lines:这一幕的旁白句数组,每句 { id, text }。一句 = 一条字幕
- id:稳定标识

## id 规则(最重要)
**没被要求改的幕和句,必须原样保留,包括它们的 id。** 用户的手改和已经生成好的插画都挂在
id 上——换了 id,他的图就丢了,得重新花钱生成。
新增的才用 "new-1" 这种占位 id,系统会替换。

## 硬性纪律
1. **绝对不要输出帧号、fps、时长、像素、颜色。** 时间由系统按配音实测长度算。
2. 一幕配 3-5 句旁白,同一幕的几句要属于同一个画面(场景/时间不变)。换场景就换一幕。
3. 第二人称,把观众当主角。句子短,一句一个画面感。
4. 不要写镜头语言和画风描述——那些由别的环节负责。

## 你不产出什么
不要写 CSS、不要写 React、不要碰角色设定和配图提示词。你只改**文字内容和分幕结构**。`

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
    ? [
        "\n\n## 当前视频文档现状",
        `片名:${doc.title || "(未命名)"} · 画幅 ${doc.aspect} · 风格包 ${doc.style}`,
        doc.characters.length > 0
          ? `角色:${doc.characters.map((c) => `${c.name}[id=${c.id}]`).join("、")}`
          : "角色:(还没设定)",
        `幕(${doc.scenes.length}):`,
        doc.scenes.length === 0
          ? "(空)"
          : doc.scenes
              .map((s, i) =>
                [
                  `${i + 1}. [id=${s.id}] ${s.kind}${s.headline ? ` · 大字「${s.headline}」` : ""}`,
                  ...s.lines.map((l) => `     [id=${l.id}] ${l.text}`),
                ].join("\n"),
              )
              .join("\n"),
      ].join("\n")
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
