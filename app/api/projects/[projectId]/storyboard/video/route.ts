import { ProviderTaskFailed } from "@/lib/ai/gateway"
import { EditConflict } from "@/lib/canvas/merge-fields"
// POST = 生成某个分镜的「分镜视频」:Seedance 参考图生视频(@资产名→@图片N + duration 下发)
// → 转存 OSS → patchShot 写回 videoUrl。生成慢(排队+渲染),超时放最长。

import { NextResponse } from "next/server"
import { withProjectAi } from "@/lib/credentials/route"
import { VIDEO_GENERATING_WINDOW_MS, isGenerating } from "@/lib/script/generating"
import { generateShotVideo } from "@/lib/script/video"
import { getStoryboard, patchShot } from "@/lib/script/store"

export const maxDuration = 1800 // 生视频超时 30 分钟(与 lib/script/video.ts 的轮询上限一致)

export const POST = withProjectAi(async (request, { projectId }) => {
  const body = (await request.json().catch(() => null)) as
    | {
        nodeId?: string
        shotId?: string
        model?: string
        aspectRatio?: string
        quality?: string
        durationSec?: number
        generateAudio?: boolean
      }
    | null
  const nodeId = body?.nodeId?.trim()
  const shotId = body?.shotId?.trim()
  if (!nodeId || !shotId) return NextResponse.json({ error: "缺少 nodeId / shotId" }, { status: 400 })

  const record = await getStoryboard(projectId, nodeId)
  const shot = record?.shots.find((s) => s.id === shotId)
  if (!record || !shot) return NextResponse.json({ error: "分镜不存在" }, { status: 404 })

  // 生成中标记持久化 + 重复触发闸门(约定见 lib/script/generating.ts)。
  // 生视频是最贵的一档,重复触发的代价也最大
  if (shot.videoTaskId || isGenerating(shot.videoGeneratingAt, VIDEO_GENERATING_WINDOW_MS))
    return NextResponse.json({ error: "这格视频正在生成中(刷新页面也不会丢),生视频要几分钟,稍等" }, { status: 409 })
  // 领取任务时校验读取到的标记，只有一个并发请求可以提交给供应商。
  const started = new Date().toISOString()
  let submitted = false
  try {
    await patchShot(projectId, nodeId, shotId, { videoGeneratingAt: started, videoTaskId: null },
      { videoGeneratingAt: shot.videoGeneratingAt, videoTaskId: shot.videoTaskId })
    const videoUrl = await generateShotVideo(
      projectId,
      {
        shot,
        assets: record.assets,
        model: body?.model,
        aspectRatio: body?.aspectRatio,
        quality: body?.quality,
        durationSec: body?.durationSec,
        generateAudio: body?.generateAudio,
      },
      // 任务创建成功即持久化 taskId:本请求死了(热重载/断连),resolve 对账也能接手
      async (taskId) => {
        await patchShot(projectId, nodeId, shotId, { videoTaskId: taskId }, { videoGeneratingAt: started })
        submitted = true
      },
    )
    await patchShot(projectId, nodeId, shotId, { videoUrl, videoGeneratingAt: null, videoTaskId: null }, { videoGeneratingAt: started })
    return NextResponse.json({ videoUrl }, { headers: { "Cache-Control": "no-store" } })
  } catch (e) {
    if (e instanceof EditConflict) return NextResponse.json({ error: e.message }, { status: 409 })
    // 已受理的任务遇到轮询超时或转存异常，保留任务号供对账继续查询。
    if (!submitted || e instanceof ProviderTaskFailed) {
      await patchShot(projectId, nodeId, shotId, { videoGeneratingAt: null, videoTaskId: null }, { videoGeneratingAt: started }).catch(() => {})
    }
    console.error("[shot-video] 生成失败", e)
    return NextResponse.json({ error: e instanceof Error ? e.message : "生成失败,请重试" }, { status: 500 })
  }
})
