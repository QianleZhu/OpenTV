// 某一集的 Agent 对话。
//   GET  = 历史消息(刷新不丢)
//   POST = 一轮对话,SSE 流式;user/assistant 消息落库
//
// 与创作侧那条(app/api/projects/[projectId]/chat)刻意**分开**:系统提示、工具面、
// 领域概念都不一样。共用的只有底层基建(AI SDK / Evolink / 凭证包装器)。
//
// v1 的工具面只有一个 propose_scenes:Agent **提议**新的幕数组,由**客户端**决定是否
// 应用,再走和手动编辑完全相同的那条保存路径。为什么不让工具直接写库:用户此刻可能有
// 未保存的手改,服务端直写会盖掉;而且两条路径合流后乐观锁和撤销才有统一语义。
//
// 凭证必须用 withProjectAi 包住整个 handler(不是先调个守卫函数)——
// enterWith 在被 await 的辅助函数里不会传播到调用方,这个坑仓库里已经付过代价。

import { NextRequest, NextResponse } from "next/server"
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
import { requireProjectAccess } from "@/lib/projects/access"
import { getAgentModel } from "@/lib/ai/agent-model"
import { sceneSchema, type ShowSettings, type VideoDoc } from "@/lib/video-dsl/schema"
import { getEpisode, getOrCreateShow } from "@/lib/workflow/store"
import { appendEpisodeMessage, listEpisodeMessages, textOf } from "@/lib/workflow/messages"

type Ctx = { params: Promise<{ projectId: string; episodeId: string }> }

const SYSTEM = `你是代入式故事视频的编辑助手。用户已经有一份剧本(见下方现状),你帮他**局部微调**。

## 你产出什么
调用 propose_scenes 工具,给出**完整的**幕数组(整份替换)。每一幕:
- kind:hook(开场钩子大字,只有第一幕是)| story(插画 + 旁白)
- headline:hook 幕的大字文案。story 幕留空字符串
- lines:这一幕的旁白句数组,每句 { id, text }。一句 = 一条字幕
- id:稳定标识

## id 规则(最重要)
**没被要求改的幕和句,必须原样保留,包括它们的 id。** 用户的手改、已经生成好的插画、
已经合成好的配音都挂在 id 上——换了 id,这些全部作废,得重新花钱生成。
新增的才用 "new-1" 这种占位 id,系统会替换。

## 硬性纪律
1. **绝对不要输出帧号、fps、时长、像素、颜色。** 时间由系统按配音实测长度算。
2. 一幕配 3-5 句旁白,同一幕的几句要属于同一个画面(场景/时间不变)。换场景就换一幕。
3. 第二人称,把观众当主角。句子短,一句一个画面感。
4. 不要写镜头语言和画风描述——那些由别的环节负责。

## 你不产出什么
不要写 CSS、不要写 React、不要碰角色设定、画幅、风格包、音色 ——
**那些是节目级设定,一改就影响整档节目所有集**,不归这轮对话管。`

const proposeScenesInput = z.object({
  scenes: z.array(sceneSchema).min(1).max(40),
  summary: z.string().default(""),
})

/// 把当前这一集的现状 + 节目设定摘要成上下文。
/// Agent 要看见现状(有哪些幕、各自的 id)才能做增量修改,而不是每次从零重写。
function buildContext(doc: VideoDoc, show: ShowSettings): string {
  return [
    "\n\n## 当前这一集",
    `标题:${doc.title || "(未命名)"}`,
    `幕(${doc.scenes.length}):`,
    doc.scenes.length === 0
      ? "(空)"
      : doc.scenes
          .map((s, i) =>
            [
              `${i + 1}. [id=${s.id}] ${s.kind}${s.headline ? ` · 大字「${s.headline}」` : ""}` +
                `${s.imageUrl ? " · 已有插画" : ""}`,
              ...s.lines.map(
                (l) => `     [id=${l.id}]${l.audioUrl ? "(已配音)" : ""} ${l.text}`,
              ),
            ].join("\n"),
          )
          .join("\n"),
    "\n## 节目设定(整档节目共享,不归你改)",
    `画幅 ${show.aspect} · 风格包 ${show.style}`,
    show.characters.length > 0
      ? `角色库:${show.characters.map((c) => `${c.name}[id=${c.id}]`).join("、")}`
      : "角色库:(还没设定)",
  ].join("\n")
}

export async function GET(request: NextRequest, { params }: Ctx) {
  const { projectId, episodeId } = await params
  // 读历史不调 AI:用普通守卫,别因为没配 key 就连聊天记录都看不到
  const gate = await requireProjectAccess(request, projectId)
  if (!gate.ok) return gate.response

  const episode = await getEpisode(projectId, episodeId)
  if (!episode) return NextResponse.json({ error: "集不存在" }, { status: 404 })

  return NextResponse.json({ messages: await listEpisodeMessages(episodeId) })
}

export const POST = withProjectAi(async (request, { projectId }) => {
  // withProjectAi 只透传 projectId,episodeId 从路径里自己取
  const episodeId = request.nextUrl.pathname.split("/").at(-2) ?? ""

  const body = (await request.json().catch(() => null)) as { messages?: UIMessage[] } | null
  const messages = body?.messages ?? []

  const [episode, show] = await Promise.all([
    getEpisode(projectId, episodeId),
    getOrCreateShow(projectId),
  ])
  if (!episode) return Response.json({ error: "集不存在" }, { status: 404 })

  // 用户这条先落库:流中途断了也不该丢掉用户说过的话
  const last = messages.at(-1)
  if (last?.role === "user") {
    await appendEpisodeMessage({
      episodeId,
      role: "user",
      content: textOf(last),
      parts: last.parts,
    }).catch((e) => console.error("[workflow/chat] 用户消息落库失败:", e))
  }

  const modelMessages = await convertToModelMessages(messages, { ignoreIncompleteToolCalls: true })

  const stream = createUIMessageStream<UIMessage>({
    originalMessages: messages,
    onError: () => "对话出错,请重试。",
    onEnd: ({ responseMessage }) => {
      if (responseMessage.parts.length === 0) return
      void appendEpisodeMessage({
        episodeId,
        role: "assistant",
        content: textOf(responseMessage),
        parts: responseMessage.parts,
      }).catch((e) => console.error("[workflow/chat] 助手消息落库失败:", e))
    },
    execute: async ({ writer }) => {
      const result = streamText({
        model: getAgentModel(),
        system: SYSTEM + buildContext(episode.doc, show),
        messages: modelMessages,
        tools: {
          propose_scenes: tool({
            description:
              "提议新的幕数组(整份替换)。修改已有幕/句时沿用其原 id,新增才生成新 id。",
            inputSchema: proposeScenesInput,
            // 服务端不落库:只把提议原样回给客户端,由用户所在页面决定是否应用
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
            writer.write({ type: "text-delta", id: "err", delta: `⚠️ 生成失败:${value.errorText}` })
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

  return createUIMessageStreamResponse({ stream })
})
