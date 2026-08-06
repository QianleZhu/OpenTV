// POST = 独立视频节点的 AI 生视频:prompt + 参考图/参考视频/参考音频/首尾帧 + 全参数
// (模型/画幅/分辨率/时长/音频)→ Seedance/Kling → OSS → 返回 url。生成慢,超时 30 分钟。

import { NextResponse } from "next/server"
import { withProjectAi } from "@/lib/credentials/route"
import { generateVideo } from "@/lib/script/video"

export const maxDuration = 1800 // 30 分钟(与 lib/script/video.ts 的轮询上限一致)

export const POST = withProjectAi(async (request, { projectId }) => {
  const body = (await request.json().catch(() => null)) as
    | {
        prompt?: string
        model?: string
        imageUrls?: string[]
        videoUrls?: string[]
        audioUrls?: string[]
        durationSec?: number
        aspectRatio?: string
        quality?: string
        generateAudio?: boolean
      }
    | null
  const prompt = body?.prompt?.trim()
  if (!prompt) return NextResponse.json({ error: "提示词不能为空" }, { status: 400 })

  try {
    const url = await generateVideo(projectId, {
      prompt,
      model: body?.model,
      imageUrls: Array.isArray(body?.imageUrls) ? body.imageUrls : undefined,
      videoUrls: Array.isArray(body?.videoUrls) ? body.videoUrls : undefined,
      audioUrls: Array.isArray(body?.audioUrls) ? body.audioUrls : undefined,
      durationSec: body?.durationSec,
      aspectRatio: body?.aspectRatio,
      quality: body?.quality,
      generateAudio: body?.generateAudio,
    })
    return NextResponse.json({ url }, { headers: { "Cache-Control": "no-store" } })
  } catch (e) {
    console.error("[gen-video] 生成失败", e)
    return NextResponse.json({ error: e instanceof Error ? e.message : "生成失败,请重试" }, { status: 500 })
  }
})
