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
import { runTextVideoPipeline, type PipelineEvent } from "@/lib/workflow/graph"
import { videoDocSchema, type VideoDoc } from "@/lib/video-dsl/schema"

export const maxDuration = 300

export const POST = withProjectAi(async (request, { projectId }) => {
  const body = (await request.json().catch(() => null)) as
    | { topic?: string; extra?: string; doc?: unknown }
    | null

  const topic = body?.topic?.trim()
  if (!topic) {
    return Response.json({ error: "请先说明这支视频要讲什么" }, { status: 400 })
  }

  // 画幅和风格包沿用当前文档的设置(用户已经在右边选过了,别覆盖他的选择)
  const parsedDoc = videoDocSchema.safeParse(body?.doc)
  const base: VideoDoc = parsedDoc.success ? parsedDoc.data : videoDocSchema.parse({})

  const encoder = new TextEncoder()

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      let closed = false
      const send = (event: PipelineEvent | { type: "error"; message: string }) => {
        if (closed) return
        try {
          controller.enqueue(encoder.encode(JSON.stringify(event) + "\n"))
        } catch {
          // 客户端断开了(关页面/切路由)。标记关闭,后续事件不再尝试写,
          // 但**管线继续跑到底** —— 已经花掉的生图费用不该白扔,而且落库照常。
          closed = true
        }
      }

      // 每次段落有更新就存库:进度不依赖这个连接活着
      const persist = async (scenes: VideoDoc["scenes"]) => {
        const doc: VideoDoc = { ...base, scenes }
        try {
          await prisma.workflow.upsert({
            where: { projectId },
            update: { doc, docVersion: doc.version },
            create: { projectId, doc, docVersion: doc.version },
          })
        } catch (error) {
          console.error("[workflow/generate] 落库失败:", error)
          send({ type: "warn", message: "这一步的结果没能存进数据库(界面上仍然可见)" })
        }
      }

      // 逐张回填的图也要落库,否则跑到一半关页面,图就白生了
      let current: VideoDoc["scenes"] = []

      try {
        await runTextVideoPipeline({
          projectId,
          topic,
          extra: body?.extra,
          style: base.style,
          aspect: base.aspect,
          onEvent: (event) => {
            send(event)
            if (event.type === "scenes" || event.type === "done") {
              current = event.scenes
              void persist(current)
            } else if (event.type === "image") {
              current = current.map((s) =>
                s.id === event.sceneId ? { ...s, imageUrl: event.url } : s,
              )
              void persist(current)
            }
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
