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
  streamText,
  tool,
  toUIMessageStream,
  type UIMessage,
} from "ai"
import { runAgent } from "@/lib/workflow/agent"
import { tasks, control, scheduleProduction, followImages } from "@/lib/workflow/tasks/queue"
import { z } from "zod"
import { withProjectAi } from "@/lib/credentials/route"
import { requireProjectAccess } from "@/lib/projects/access"
import { getAgentModel } from "@/lib/ai/agent-model"
import { sceneSchema, type ShowSettings, type VideoDoc } from "@/lib/video-dsl/schema"
import { getEpisode, getOrCreateShow } from "@/lib/workflow/store"
import { getPrompt } from "@/lib/prompts/store"
import { appendEpisodeMessage, listEpisodeMessages, textOf } from "@/lib/workflow/messages"
import { readEdit } from "@/lib/workflow/edit-store"
import { findClip } from "@/lib/workflow/edit-commands"

type Ctx = { params: Promise<{ projectId: string; episodeId: string }> }


const proposeScenesInput = z.object({
  scenes: z.array(sceneSchema).min(1).max(60),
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
  /// voice 在旁白音色确认后才开始。
  phase: z.enum(["characters", "render", "voice"]),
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
              ...s.lines.map((l) => `     [id=${l.id}] ${l.text}${l.audioUrl ? " · 已配音" : ""}`),
            ].join("\n"),
          )
          .join("\n"),
    "\n## 节目设定(整档节目共享,不归你改)",
    `画幅 ${show.aspect} · 风格包 ${show.style}`,
    `旁白音色 ${show.narrationVoice || "供应商默认"}`,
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

export const POST = withProjectAi(async (request, { projectId, session }) => {
  // withProjectAi 只透传 projectId,episodeId 从路径里自己取
  const episodeId = request.nextUrl.pathname.split("/").at(-2) ?? ""

  const body = (await request.json().catch(() => null)) as { messages?: UIMessage[]; selectedClipId?: string; timeline?: boolean } | null
  const messages = body?.messages ?? []

  const [episode, show] = await Promise.all([
    getEpisode(projectId, episodeId),
    getOrCreateShow(projectId),
  ])
  if (!episode) return Response.json({ error: "集不存在" }, { status: 404 })
  // 选区只指向此集已保存的剪辑片段，工具不能改轨道或自选目标。
  const edit = body?.timeline === true || typeof body?.selectedClipId === "string" ? await readEdit(projectId, episodeId) : null
  const target = edit && body?.selectedClipId ? findClip(edit.doc, body.selectedClipId) : null
  const replacementTarget = target?.clip ?? null
  const replacementKind = target?.track.kind === "music" ? "纯音乐" : replacementTarget?.kind === "audio" || replacementTarget?.kind === "subtitle" ? "配音" : "画面"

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
      const scope = { projectId, episodeId, userId: session.user.id }
      const recent = await tasks.findMany({
        where: { ...scope, parentTaskId: null }, orderBy: { createdAt: "desc" }, take: 10,
        select: { id: true, type: true, targetId: true, status: true, progress: true },
      })
      const prompt = await getPrompt("workflow.chat.system")
      await runAgent(modelMessages, async (history, first) => {
        const result = streamText({
          // 文字模型是节目设定:对话和管线共用一个脑子,在右栏「节目设定」里选
          model: getAgentModel(show.chatModel || undefined),
          // SYSTEM 默认值在 lib/workflow/prompts.ts,可被 /prompts 管理页覆盖(改完即生效)
          system: prompt + "\n最近任务（最新在前）：" + JSON.stringify(recent) + "\n任务受理后立即回复，不能把排队说成完成。需要素材时调用 get_task_result。" + buildContext(episode.doc, show) + (edit ? "\n剪辑模式下，要求按已有字幕配音必须使用 dub_subtitles，不要自行撰写台词。只有独立旁白或背景音乐用 propose_audio，选中片段需要替换时用 propose_clip_replacement。配乐只描述音乐风格。用户点击后才生成。" : "") + (replacementTarget
            ? `\n用户在时间轴选中${replacementKind}片段 ${replacementTarget.id}。修改字幕文字使用 edit_subtitle。用户要求定向替换素材时用 propose_clip_replacement 提议新的${replacementKind}，沿用剪辑位置。生成配音时 prompt 填实际要念的句子。${replacementTarget.kind === "subtitle" ? "当前字幕原文：" + JSON.stringify(replacementTarget.text) : ""}`
            : ""),
          messages: history,
          tools: {
            ...(edit ? {
              animate_image: tool({
                description: "用户明确要求用已提交的图片任务生成视频时执行，图片未完成时自动等待。",
                inputSchema: z.object({ imageTaskId: z.string(), prompt: z.string().min(1) }),
                execute: async ({ imageTaskId, prompt }, { toolCallId }) =>
                  followImages(scope, [imageTaskId], "video", prompt, toolCallId),
              }),
              review_images: tool({
                description: "用户要求评选已提交的多个图片任务时执行，等待所有任务结束后统一评审。",
                inputSchema: z.object({ imageTaskIds: z.array(z.string()).min(2), prompt: z.string().min(1) }),
                execute: async ({ imageTaskIds, prompt }, { toolCallId }) =>
                  followImages(scope, imageTaskIds, "review", prompt, toolCallId),
              }),
            } : {}),
            get_task_result: tool({
              description: "按任务 ID 查询本集最新状态和实际素材地址",
              inputSchema: z.object({ taskId: z.string() }),
              execute: async ({ taskId }) => tasks.findFirst({
                where: { ...scope, id: taskId }, select: { status: true, result: true, progress: true, error: true },
              }),
            }),
            control_task: tool({
              description: "用户明确要求取消或重试指定任务时执行",
              inputSchema: z.object({ taskId: z.string(), action: z.enum(["cancel", "retry"]) }),
              execute: async ({ taskId, action }) => ({ status: (await control(scope, taskId, action))?.status ?? "不可操作" }),
            }),
            // 空音轨也可以提议生成，用户确认后才请求音频模型。
            ...(edit ? {
              // 按剪辑顺序固定字幕范围，模型只选择范围，不提供台词。
              dub_subtitles: tool({
                description: "按当前字幕轨逐句配音。默认全部，明确要求选中一句时用 selected。",
                inputSchema: z.object({ scope: z.enum(["all", "selected"]) }),
                execute: async ({ scope }) => {
                  const row = edit.doc.tracks.find((track) => track.kind === "subtitle")
                  const lines = (row?.clips ?? []).filter((line) => line.text.trim() && (scope === "all" || line.id === replacementTarget?.id))
                    .sort((a, b) => a.startFrame - b.startFrame)
                  if (!lines.length) return { error: "没有可配音的字幕，请检查选区" }
                  return { audioTrack: "voice", subtitleIds: lines.map((line) => line.id),
                    prompt: "逐句朗读 " + lines.length + " 条字幕，按句计费。首句：" + lines[0].text }
                },
              }),
              propose_audio: tool({
                description: "仅新增独立人声或背景音乐。已有字幕配音必须用 dub_subtitles。voice 填要朗读的原文，music 描述纯音乐风格、乐器和情绪。",
                inputSchema: z.object({ audioTrack: z.enum(["voice", "music"]), prompt: z.string().trim().min(1).max(1000) }),
                execute: async ({ audioTrack, prompt }) => ({ audioTrack, prompt }),
              }),
            } : {}),
            ...(replacementTarget?.kind === "subtitle" ? {
              edit_subtitle: tool({
                description: "改写或翻译选中字幕，保留原时长和音轨，用户确认后应用",
                inputSchema: z.object({ text: z.string().trim().min(1) }),
                execute: async ({ text }) => ({ clipId: replacementTarget.id, original: replacementTarget.text, text }),
              }),
            } : {}),
            ...(replacementTarget ? {
              propose_clip_replacement: tool({
                description: "提议选中片段的替换方案。配音使用实际要念的句子，背景音乐填写纯音乐风格，画面使用画面描述。用户确认生成后可以预览并应用。",
                inputSchema: z.object({ prompt: z.string().trim().min(1).max(3000), follow: z.enum(["video", "review"]).optional().describe("仅画面适用。用户明确要求改图后生成视频用 video，生成三张并评选用 review"), followPrompt: z.string().max(1000).optional() }),
                execute: async ({ prompt, follow, followPrompt }) => ({ clipId: replacementTarget.id, prompt, follow, followPrompt, audioTrack: replacementKind === "纯音乐" ? "music" : replacementKind === "配音" ? "voice" : undefined }),
              }),
            } : {}),
            // 立即提交后台任务，工具结果只代表受理状态。
            start_production: tool({
              description:
                "开始制作这一集。默认分段(剧本→确认→定妆→确认→插画→确认音色→配音)。仅在用户明确同意开工后调用;已有内容时等于整体重做。",
              inputSchema: startProductionInput,
              execute: async (input, { toolCallId }) => scheduleProduction(scope, { ...input, phase: "script" }, toolCallId),
            }),

            continue_production: tool({
              description:
                "进入制作的下一段(characters=定妆 / render=插画 / voice=配音),或带 feedback 重做定妆。在用户确认上一段之后调用，生成配音前确认音色。",
              inputSchema: continueProductionInput,
              execute: async (input, { toolCallId }) => scheduleProduction(scope, input, toolCallId),
            }),
            propose_scenes: tool({
              description:
                "提议新的幕数组(整份替换)。修改已有幕/句时沿用其原 id,新增才生成新 id。",
              inputSchema: proposeScenesInput,
              // 服务端不落库:只把提议原样回给客户端,由用户所在页面决定是否应用
              execute: async ({ scenes, summary }) => ({ ok: true, count: scenes.length, summary }),
            }),
          },
        })

        const reader = toUIMessageStream({
          stream: result.stream, sendStart: first, sendFinish: false,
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
              return { replies: [], again: false }
            }
            writer.write(value)
          }
        } finally {
          reader.releaseLock()
        }
        return { replies: (await result.response).messages, again: (await result.toolResults).length > 0 }
      })
      writer.write({ type: "finish" })
    },
  })

  return createUIMessageStreamResponse({ stream })
})
