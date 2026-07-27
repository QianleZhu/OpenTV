// POST = 独立视频节点的 AI 生视频:prompt + 参考图/首尾帧 + 全参数(模型/画幅/分辨率/时长/音频)
// → Seedance/Kling → OSS → 返回 url。生成慢,超时 20 分钟。

import { NextRequest, NextResponse } from "next/server"
import { auth } from "@/lib/auth"
import { findAccessibleProject } from "@/lib/workflow/project-access"
import { generateVideo } from "@/lib/script/video"

export const maxDuration = 1200

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ projectId: string }> },
) {
  const session = await auth.api.getSession({ headers: request.headers })
  if (!session) return NextResponse.json({ error: "未登录" }, { status: 401 })
  const { projectId } = await params
  const project = await findAccessibleProject(projectId, session.user.id)
  if (!project) return NextResponse.json({ error: "项目不存在或无权访问" }, { status: 404 })

  const body = (await request.json().catch(() => null)) as
    | {
        prompt?: string
        model?: string
        imageUrls?: string[]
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
}
