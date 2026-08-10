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
  if (isGenerating(shot.videoGeneratingAt, VIDEO_GENERATING_WINDOW_MS))
    return NextResponse.json({ error: "这格视频正在生成中(刷新页面也不会丢),生视频要几分钟,稍等" }, { status: 409 })
  await patchShot(projectId, nodeId, shotId, { videoGeneratingAt: new Date().toISOString() })

  try {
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
      (taskId) => patchShot(projectId, nodeId, shotId, { videoTaskId: taskId }),
    )
    await patchShot(projectId, nodeId, shotId, { videoUrl, videoGeneratingAt: null, videoTaskId: null })
    return NextResponse.json({ videoUrl }, { headers: { "Cache-Control": "no-store" } })
  } catch (e) {
    await patchShot(projectId, nodeId, shotId, { videoGeneratingAt: null, videoTaskId: null }).catch(() => {})
    console.error("[shot-video] 生成失败", e)
    return NextResponse.json({ error: e instanceof Error ? e.message : "生成失败,请重试" }, { status: 500 })
  }
})
