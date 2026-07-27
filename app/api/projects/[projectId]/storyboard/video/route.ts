// POST = 生成某个分镜的「分镜视频」:Seedance 参考图生视频(@资产名→@图片N + duration 下发)
// → 转存 OSS → patchShot 写回 videoUrl。生成慢(排队+渲染),超时放最长。

import { NextRequest, NextResponse } from "next/server"
import { auth } from "@/lib/auth"
import { findAccessibleProject } from "@/lib/workflow/project-access"
import { generateShotVideo } from "@/lib/script/video"
import { getStoryboard, patchShot } from "@/lib/script/store"

export const maxDuration = 1200 // 生视频超时 20 分钟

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

  try {
    const videoUrl = await generateShotVideo(projectId, {
      shot,
      assets: record.assets,
      model: body?.model,
      aspectRatio: body?.aspectRatio,
      quality: body?.quality,
      durationSec: body?.durationSec,
      generateAudio: body?.generateAudio,
    })
    await patchShot(projectId, nodeId, shotId, { videoUrl })
    return NextResponse.json({ videoUrl }, { headers: { "Cache-Control": "no-store" } })
  } catch (e) {
    console.error("[shot-video] 生成失败", e)
    return NextResponse.json({ error: e instanceof Error ? e.message : "生成失败,请重试" }, { status: 500 })
  }
}
