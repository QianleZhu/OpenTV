// POST = 独立视频节点的 AI 生视频:prompt + 参考图/参考视频/参考音频/首尾帧 + 全参数
// (模型/画幅/分辨率/时长/音频)→ Evolink → OSS → 返回 URL。

import { NextResponse } from "next/server"
import { z } from "zod"
import { withProjectAi } from "@/lib/credentials/route"
import { generateVideo } from "@/lib/script/video"

export const maxDuration = 1800 // 30 分钟(与 lib/script/video.ts 的轮询上限一致)

// 限定请求的形状。参考视频会在扣费前读取媒体时长。
const videoRequest = z.object({
  prompt: z.string().trim().min(1),
  model: z.string().optional(),
  mode: z.enum(["t2v", "ref"]).optional(),
  imageUrls: z.array(z.httpUrl()).max(30).optional(),
  videoUrls: z.array(z.httpUrl()).max(10).optional(),
  audioUrls: z.array(z.httpUrl()).max(10).optional(),
  durationSec: z.number().optional(),
  aspectRatio: z.string().optional(),
  quality: z.string().optional(),
  generateAudio: z.boolean().optional(),
})

// 验证视频请求后提交任务，并返回可长期访问的结果。
export const POST = withProjectAi(async (request, { projectId }) => {
  const parsed = videoRequest.safeParse(await request.json().catch(() => null))
  if (!parsed.success) {
    const error = parsed.error.issues[0]?.path[0] === "prompt" ? "提示词不能为空" : "生视频参数有误"
    return NextResponse.json({ error }, { status: 400 })
  }

  try {
    const url = await generateVideo(projectId, parsed.data)
    return NextResponse.json({ url }, { headers: { "Cache-Control": "no-store" } })
  } catch (e) {
    console.error("[gen-video] 生成失败", e)
    return NextResponse.json({ error: e instanceof Error ? e.message : "生成失败,请重试" }, { status: 500 })
  }
})
