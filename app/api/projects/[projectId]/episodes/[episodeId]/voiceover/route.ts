// 只重新配音,不重跑整条管线。
//
// 为什么单独开一条:换个音色不该把剧本、定妆图、插画全部重做 —— 那些是花了真金白银
// 生成的,而且用户已经手改过。这条只碰 lines 的 audioUrl / durationSec。
//
// 音色是**节目级**设定:换了就整档节目都用它,所以顺手写回 show,不是写进这一集。
import { withProjectAi } from "@/lib/credentials/route"
import { synthesizeLine } from "@/lib/workflow/tts"
import { resolveNarratorVoice } from "@/lib/workflow/voices"
import { getEpisode, getOrCreateShow, saveEpisodeDoc, updateShow } from "@/lib/workflow/store"
import type { VideoDoc } from "@/lib/video-dsl/schema"

export const maxDuration = 300

/// 与生图同理:并发别打满。
const TTS_CONCURRENCY = 3

export const POST = withProjectAi(async (request, { projectId }) => {
  const episodeId = request.nextUrl.pathname.split("/").at(-2) ?? ""

  const body = (await request.json().catch(() => null)) as { voice?: string } | null

  const [episode, show] = await Promise.all([
    getEpisode(projectId, episodeId),
    getOrCreateShow(projectId),
  ])
  if (!episode) return Response.json({ error: "集不存在" }, { status: 404 })

  const voice = resolveNarratorVoice(body?.voice ?? show.voice)
  const jobs = episode.doc.scenes.flatMap((s) =>
    s.lines.filter((l) => l.text.trim()).map((l) => ({ sceneId: s.id, line: l })),
  )
  if (jobs.length === 0) return Response.json({ error: "这一集没有可配音的句子" }, { status: 400 })

  const encoder = new TextEncoder()

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      let closed = false
      const send = (event: unknown) => {
        if (closed) return
        try {
          controller.enqueue(encoder.encode(JSON.stringify(event) + "\n"))
        } catch {
          // 客户端断开。后续不再写,但**配音继续跑完** —— 已产生的调用费用不该白扔。
          closed = true
        }
      }

      let scenes: VideoDoc["scenes"] = episode.doc.scenes
      const persist = async () => {
        // 此刻服务端是唯一写者(客户端在重配期间让出写权),baseVersion 传 null。
        // 回传新版本号让客户端刷新 baseVersion,否则它之后每次手改都 409。
        const r = await saveEpisodeDoc(projectId, episodeId, { ...episode.doc, scenes }, null).catch(
          (e) => {
            console.error("[episodes/voiceover] 落库失败:", e)
            return null
          },
        )
        if (r?.ok) send({ type: "saved", version: r.version })
      }

      // 音色写进节目设定:这是整档节目的嗓子,下次生成新集直接沿用,不用每次重选
      await updateShow(projectId, { voice }).catch((e) =>
        console.error("[episodes/voiceover] 音色落库失败:", e),
      )

      send({ type: "stage", stage: "voiceover", message: `正在用新音色重配 ${jobs.length} 句…` })

      let okCount = 0
      try {
        for (let i = 0; i < jobs.length; i += TTS_CONCURRENCY) {
          const batch = jobs.slice(i, i + TTS_CONCURRENCY)
          const results = await Promise.all(
            batch.map(async ({ sceneId, line }) => {
              try {
                const r = await synthesizeLine(projectId, line.text, { voice })
                return { sceneId, lineId: line.id, ...r }
              } catch (error) {
                console.error(`[episodes/voiceover] 配音失败(${line.id}):`, error)
                send({
                  type: "warn",
                  message: `一句配音失败(保留原音频):${line.text.slice(0, 12)}…`,
                })
                return null
              }
            }),
          )

          for (const r of results) {
            if (!r) continue
            okCount++
            scenes = scenes.map((s) =>
              s.id === r.sceneId
                ? {
                    ...s,
                    lines: s.lines.map((l) =>
                      l.id === r.lineId
                        ? { ...l, audioUrl: r.audioUrl, durationSec: r.durationSec }
                        : l,
                    ),
                  }
                : s,
            )
            send({
              type: "lineAudio",
              sceneId: r.sceneId,
              lineId: r.lineId,
              audioUrl: r.audioUrl,
              durationSec: r.durationSec,
            })
          }
          await persist()
        }

        send({ type: "doneVoiceover", ok: okCount, total: jobs.length })
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        console.error("[episodes/voiceover] 重配失败:", error)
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
      "X-Accel-Buffering": "no",
    },
  })
})
