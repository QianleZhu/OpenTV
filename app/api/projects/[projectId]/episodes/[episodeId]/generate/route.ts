// 为某一集跑完整管线,NDJSON 流式回吐进度。
//
// 为什么是流式而不是「提交任务 → 轮询」:整条管线里最慢的是生图和配音。但因为视频文档
// 是唯一事实源、Player 一改就重渲,**长耗时反而能变成优势**:剧本先出 → 立刻能预览
// (有字幕没画面);配图逐张回填 → 画面一张张长出来;配音逐句回填 → 时间轴按真实长度重排。
//
// 「不建队列也不丢进度」:**每一步都立刻存库**。用户关掉页面,刷新回来已完成的部分还在。
// 真正的队列 + 断点恢复要等运行基建(spec §3),cron / 无人值守才非它不可。
//
// 画幅 / 风格包 / 音色 / 角色库从**节目设定**取,不从这一集取 —— 它们是跨集共享的。
// 管线新产出的角色会回写到节目的角色库,下一集就能复用同一张定妆图。
import { withProjectAi } from "@/lib/credentials/route"
import { runStoryPhase, type PhaseId, type PipelineEvent } from "@/lib/workflow/graph"
import { getEpisode, getOrCreateShow, saveEpisodeDoc, updateShow } from "@/lib/workflow/store"
import type { Character, VideoDoc } from "@/lib/video-dsl/schema"
import { applyVoice } from "@/lib/workflow/voice-lines"

export const maxDuration = 300

export const POST = withProjectAi(async (request, { projectId }) => {
  // withProjectAi 只透传 projectId,episodeId 从路径里取(.../episodes/<id>/generate)
  const episodeId = request.nextUrl.pathname.split("/").at(-2) ?? ""

  const body = (await request.json().catch(() => null)) as
    | { topic?: string; extra?: string; targetSeconds?: number; phase?: string; feedback?: string }
    | null

  // 阶段闸门(路线 B 的人在环):script(免费)→ 确认 → characters(定妆)→ 确认 → render。
  // "all" = 全自动一口气跑完。不认识的值当 "all",别因为客户端小版本差异就拒服务。
  const phase: PhaseId | "all" =
    body?.phase === "script" || body?.phase === "characters" || body?.phase === "render" || body?.phase === "voice"
      ? body.phase
      : "all"

  const topic = body?.topic?.trim()
  if ((phase === "script" || phase === "all") && !topic) {
    return Response.json({ error: "请先说明这一集要讲什么" }, { status: 400 })
  }

  const [episode, show] = await Promise.all([
    getEpisode(projectId, episodeId),
    getOrCreateShow(projectId),
  ])
  if (!episode) return Response.json({ error: "集不存在" }, { status: 404 })

  // 后两段的输入是库里已有的剧本 —— 没有剧本就没得画、没得配
  if (phase !== "script" && phase !== "all" && episode.doc.scenes.length === 0) {
    return Response.json({ error: "这一集还没有剧本,先聊出剧本再继续" }, { status: 400 })
  }

  // 目标时长。先做 1 分钟验证形态,跑通了再放长 —— 一集 7 分钟意味着几十张图,
  // 那个量级会真正需要队列 + 断点恢复(spec §3),不该在验证阶段就撞上去。
  const targetSeconds = Math.min(600, Math.max(15, Math.round(body?.targetSeconds ?? 60)))

  const encoder = new TextEncoder()

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      let closed = false
      const send = (event: unknown) => {
        if (closed) return
        try {
          controller.enqueue(encoder.encode(JSON.stringify(event) + "\n"))
        } catch {
          // 客户端断开(关页面/切路由)。后续事件不再写,但**管线继续跑到底** ——
          // 已经花掉的生图/配音费用不该白扔,而且落库照常。
          closed = true
        }
      }

      let scenes: VideoDoc["scenes"] = episode.doc.scenes
      let characters: Character[] = show.characters
      let docWrites = Promise.resolve()
      let characterWrites = Promise.resolve()

      // 同一集的渐进产物顺序写入，晚完成的旧写入不能盖住新配音。
      const persistDoc = () => {
        const doc: VideoDoc = { ...episode.doc, scenes }
        // 这里不做乐观锁:管线是此刻唯一的写者(客户端在生成期间让出写权),
        // 传 null 表示「以我为准」。回传新版本号让客户端刷新它的 baseVersion,
        // 否则它之后每次手动保存都会 409(实测踩过)。
        docWrites = docWrites.then(async () => {
          const result = await saveEpisodeDoc(projectId, episodeId, doc, null)
          if (result.ok) send({ type: "saved", version: result.version })
        }).catch((error) => {
          console.error("[episodes/generate] 落库失败:", error)
          send({ type: "warn", message: "初稿保存失败，请重试当前制作阶段" })
        })
      }

      // 角色库回写到**节目**,不写进这一集 —— 下一集能直接复用同一张定妆图,
      // 不用重新生成(既省钱,又保证同一个人跨集长得一样)。
      const persistCharacters = () => {
        const snapshot = characters
        characterWrites = characterWrites.then(async () => { await updateShow(projectId, { characters: snapshot }) }).catch((e) =>
          console.error("[episodes/generate] 角色库落库失败:", e),
        )
      }

      try {
        await runStoryPhase({
          projectId,
          phase,
          topic,
          extra: body?.extra,
          style: show.style,
          aspect: show.aspect,
          chatModel: show.chatModel,
          narrationVoice: show.narrationVoice,
          targetSeconds,
          // characters / render 段的输入 = 这一集当前的幕
          initialScenes: episode.doc.scenes,
          // 已有角色库传进去:命中同名角色就复用定妆图,不重复生成
          existingCharacters: show.characters,
          // 定妆返工:被反馈点名的角色改外观重生成,其余原样保留
          characterFeedback: body?.feedback,
          onEvent: (event: PipelineEvent) => {
            send(event)
            switch (event.type) {
              case "scenes":
                scenes = event.scenes
                persistDoc()
                break
              case "characters":
                characters = event.characters
                persistCharacters()
                break
              case "characterSheet":
                characters = characters.map((c) =>
                  c.id === event.characterId ? { ...c, sheetUrl: event.url } : c,
                )
                persistCharacters()
                break
              case "image":
                scenes = scenes.map((s) =>
                  s.id === event.sceneId ? { ...s, imageUrl: event.url } : s,
                )
                persistDoc()
                break
              case "voice":
                scenes = applyVoice(scenes, event)
                persistDoc()
                break
              case "done":
                scenes = event.scenes
                characters = event.characters
                persistDoc()
                persistCharacters()
                break
              default:
                break // stage / warn 不改数据
            }
          },
        })
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        console.error("[episodes/generate] 管线失败:", error)
        send({ type: "error", message })
      } finally {
        await Promise.all([docWrites, characterWrites])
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
