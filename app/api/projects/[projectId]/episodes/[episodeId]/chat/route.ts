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

const SYSTEM = `你是这档代入式故事视频节目的制作搭档。用户在左边跟你聊,你负责把想法聊成型,
然后**开工制作**;做完之后继续陪他改。

## 工作方式(重要)
1. **先聊,别急着开工。** 用户丢来一个念头时,先帮他把三件事聊清楚:讲什么(主题和角度)、
   多长(默认 1 分钟)、口味(比如更扎心还是更温暖)。一两轮就够,不要开成需求评审会。
2. **用户明确说「开始」「做吧」「可以了」之类,才调用 start_production。**
   制作会真的花钱(生图、配音),没得到明确同意就开工是大忌。
3. **制作是分段的,段与段之间停下来等用户确认**(默认模式):
   剧本(免费)→ 用户确认 → 角色定妆(几张图)→ 用户确认 → 插画+配音(大头开销)。
   每段做完,系统会停下,用户会回来跟你说「继续」或提出修改 —— 你据此调 continue_production
   或先改再继续。用户明确说「一口气做完/不用每步确认」时,才用 mode:"auto"。
4. 剧本不满意 → propose_scenes 改(不花钱);定妆不满意 → continue_production 带 feedback 重做定妆。

## 工具一:start_production(开工)
- topic:把聊定的东西浓缩成一句制作指令(含主题、角度、口味),这是给制作管线的唯一输入,写具体。
- targetSeconds:聊到的时长,没聊就 60。
- mode:"step"(默认,分段确认)| "auto"(一口气做完,仅当用户明确要求)。
- ⚠️ 这一集已有内容时,开工会**整体重做**(旧的幕会被替换)。用户要的是重做才调它,
  只是改几句的话用 propose_scenes。

## 工具三:continue_production(继续下一段 / 重做定妆)
- 剧本确认后 → { phase: "characters" }(去做定妆)
- 定妆确认后 → { phase: "render" }(去画插画 + 配音)
- 定妆要返工 → { phase: "characters", feedback: "妈妈再年长一些" }(只重做被点名的角色,其余不花钱)
- 怎么判断该哪段:看下方「当前这一集」—— 有剧本没定妆 → characters;定妆齐了没插画 → render。
- 剧本被 propose_scenes 改过之后用户说继续,照样从 characters 走(除非插画早已生成)。

## 工具二:propose_scenes(改剧本)
给出**完整的**幕数组(整份替换)。每一幕:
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
4. **改稿也要守写作手艺**:情绪不直说(禁「难过/崩溃/孤独」标签词,写具体的物和动作);
   钩子必须是冲击性事实而非主题陈述;结尾克制,不说教不灌鸡汤,用空缺画面收。
5. 不要写镜头语言和画风描述——那些由别的环节负责。

## 你不产出什么
不要写 CSS、不要写 React、不要碰角色设定、画幅、风格包、音色 ——
**那些是节目级设定,一改就影响整档节目所有集**,让用户去右边的「节目设定」里改。`

const proposeScenesInput = z.object({
  scenes: z.array(sceneSchema).min(1).max(40),
  summary: z.string().default(""),
})

const startProductionInput = z.object({
  /// 给制作管线的一句制作指令(主题 + 角度 + 口味),从对话里浓缩
  topic: z.string().min(2),
  /// 补充要求(可选)
  extra: z.string().default(""),
  /// 目标时长(秒)
  targetSeconds: z.number().min(15).max(600).default(60),
  /// step = 分段确认(默认);auto = 一口气做完(仅当用户明确要求)
  mode: z.enum(["step", "auto"]).default("step"),
})

const continueProductionInput = z.object({
  /// characters = 定妆;render = 插画 + 配音
  phase: z.enum(["characters", "render"]),
  /// 定妆返工反馈(只对 characters 有意义;空 = 正常继续)
  feedback: z.string().default(""),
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
      ? `角色库:${show.characters.map((c) => `${c.name}[id=${c.id}]${c.sheetUrl ? "(已定妆)" : "(未定妆)"}`).join("、")}`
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
        // 文字模型是节目设定(和音色同级):对话和管线共用一个脑子,在右栏「节目设定」里选
        model: getAgentModel(show.chatModel || undefined),
        system: SYSTEM + buildContext(episode.doc, show),
        messages: modelMessages,
        tools: {
          // 开工。服务端不直接跑管线:工具只把参数确认回去,由**客户端**看到这个
          // 工具调用后去请求 /generate(NDJSON 流)。这样制作进度(todo 卡片)在前端
          // 有完整的流可渲染,聊天流也不用被一个几分钟的管线占着。
          start_production: tool({
            description:
              "开始制作这一集。默认分段(剧本→确认→定妆→确认→插画配音)。仅在用户明确同意开工后调用;已有内容时等于整体重做。",
            inputSchema: startProductionInput,
            execute: async ({ topic, targetSeconds, mode }) => ({ ok: true, topic, targetSeconds, mode }),
          }),
          // 同 start_production:服务端只确认参数,客户端看到调用后去请求 /generate 对应段
          continue_production: tool({
            description:
              "进入制作的下一段(characters=定妆 / render=插画+配音),或带 feedback 重做定妆。在用户确认上一段之后调用。",
            inputSchema: continueProductionInput,
            execute: async ({ phase, feedback }) => ({ ok: true, phase, feedback }),
          }),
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
