// 跑一条图文视频管线,NDJSON 流式回吐进度。
//
// 为什么是流式而不是「提交任务 → 轮询」:整条管线里最慢的是生图(每张十几秒,一支视频
// 5-6 张)。但因为视频文档是唯一事实源、Player 一改就重渲,**长耗时反而能变成优势**:
// 文案先出 → 立刻能预览纯文字视频;配图逐张回填 → 画面一张张长出来。用户看着它成片,
// 而不是干等几分钟。
//
// 关键的「不建队列也不丢进度」:**每一步都立刻存库**。用户关掉页面,刷新回来时
// 已完成的部分还在(只是没跑完的那些图没了)。真正的队列 + 断点恢复要等运行基建
// (spec §3),cron / 无人值守才非它不可;有人看着的场景这样够用。
//
// 凭证必须用 withProjectAi 包住整个 handler —— 里面的模型调用和生图都靠 AsyncLocalStorage
// 拿 key,而且生图的 HTTP 请求会在 handler 返回之后才发出。

import { prisma } from "@/lib/db"
import { withProjectAi } from "@/lib/credentials/route"
import { runStoryVideoPipeline, type PipelineEvent } from "@/lib/workflow/graph"
import { parseVideoDoc, videoDocSchema, type VideoDoc } from "@/lib/video-dsl/schema"

export const maxDuration = 300

export const POST = withProjectAi(async (request, { projectId }) => {
  const body = (await request.json().catch(() => null)) as
    | { topic?: string; extra?: string; targetSeconds?: number; doc?: unknown }
    | null

  const topic = body?.topic?.trim()
  if (!topic) {
    return Response.json({ error: "请先说明这支视频要讲什么" }, { status: 400 })
  }

  // 目标时长。先做 1 分钟验证形态,跑通了再放长 —— 一集 7 分钟意味着几十张图,
  // 那个量级会真正需要队列 + 断点恢复(spec §3),不该在验证阶段就撞上去。
  const targetSeconds = Math.min(600, Math.max(15, Math.round(body?.targetSeconds ?? 60)))

  // 画幅和风格包沿用当前文档的设置(用户已经在右边选过了,别覆盖他的选择)
  const base: VideoDoc = parseVideoDoc(body?.doc) ?? videoDocSchema.parse({ scenes: [] })

  const encoder = new TextEncoder()

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      let closed = false
      const send = (
        event:
          | PipelineEvent
          | { type: "error"; message: string }
          // 管线每存一次库就把新版本号回传:客户端据此刷新它的乐观锁 baseVersion。
          // 不回传的话,客户端的 baseVersion 停在页面加载那一刻,而这边每存一次就把
          // updatedAt 推新 —— 客户端之后每次自动保存都必然 409(实测刷屏)。
          | { type: "saved"; version: string },
      ) => {
        if (closed) return
        try {
          controller.enqueue(encoder.encode(JSON.stringify(event) + "\n"))
        } catch {
          // 客户端断开了(关页面/切路由)。标记关闭,后续事件不再尝试写,
          // 但**管线继续跑到底** —— 已经花掉的生图费用不该白扔,而且落库照常。
          closed = true
        }
      }

      // 每次有更新就存库:进度不依赖这个连接活着
      const persist = async (scenes: VideoDoc["scenes"], characters: VideoDoc["characters"]) => {
        const doc: VideoDoc = { ...base, scenes, characters }
        try {
          const saved = await prisma.workflow.upsert({
            where: { projectId },
            update: { doc, docVersion: doc.version },
            create: { projectId, doc, docVersion: doc.version },
          })
          send({ type: "saved", version: saved.updatedAt.toISOString() })
        } catch (error) {
          console.error("[workflow/generate] 落库失败:", error)
          send({ type: "warn", message: "这一步的结果没能存进数据库(界面上仍然可见)" })
        }
      }

      // 逐张回填的图也要落库,否则跑到一半关页面,图就白生了
      let scenes: VideoDoc["scenes"] = []
      let characters: VideoDoc["characters"] = []

      try {
        await runStoryVideoPipeline({
          projectId,
          topic,
          extra: body?.extra,
          style: base.style,
          aspect: base.aspect,
          targetSeconds,
          onEvent: (event: PipelineEvent) => {
            send(event)
            switch (event.type) {
              case "scenes":
                scenes = event.scenes
                break
              case "characters":
                characters = event.characters
                break
              case "done":
                scenes = event.scenes
                characters = event.characters
                break
              case "characterSheet":
                characters = characters.map((c) =>
                  c.id === event.characterId ? { ...c, sheetUrl: event.url } : c,
                )
                break
              case "image":
                scenes = scenes.map((s) =>
                  s.id === event.sceneId ? { ...s, imageUrl: event.url } : s,
                )
                break
              case "lineAudio":
                scenes = scenes.map((s) =>
                  s.id === event.sceneId
                    ? {
                        ...s,
                        lines: s.lines.map((l) =>
                          l.id === event.lineId
                            ? { ...l, audioUrl: event.audioUrl, durationSec: event.durationSec }
                            : l,
                        ),
                      }
                    : s,
                )
                break
              default:
                return // stage / warn 不改文档,不用落库
            }
            void persist(scenes, characters)
          },
        })
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        console.error("[workflow/generate] 管线失败:", error)
        send({ type: "error", message })
      } finally {
        if (!closed) controller.close()
      }
    },
  })

  return new Response(stream, {
    headers: {
      "Content-Type": "application/x-ndjson; charset=utf-8",
      "Cache-Control": "no-store",
      // 关掉反代缓冲,否则 Caddy/Nginx 会把整条流攒起来一次性吐出,流式就白做了
      "X-Accel-Buffering": "no",
    },
  })
})
