// POST = 视频关键帧抽取(业务适配层):鉴权 → 调基础设施(lib/media/keyframes)→
// 帧图传 OSS(public-read)→ 返回 {frames:[{url,timestampSec}]}。
// 消费方:Agent 引用视频节点时抽帧作视觉附件、后续的「解析」等能力。

import { NextRequest, NextResponse } from "next/server"
import { auth } from "@/lib/auth"
import { findAccessibleProject } from "@/lib/workflow/project-access"
import { extractKeyframesFromUrl } from "@/lib/media/keyframes"
import { storageKeys } from "@/lib/storage/keys"

export const runtime = "nodejs"
export const maxDuration = 120

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ projectId: string }> },
) {
  const session = await auth.api.getSession({ headers: request.headers })
  if (!session) return NextResponse.json({ error: "未登录" }, { status: 401 })
  const { projectId } = await params
  const project = await findAccessibleProject(projectId, session.user.id)
  if (!project) return NextResponse.json({ error: "项目不存在或无权访问" }, { status: 404 })

  const body = (await request.json().catch(() => null)) as { videoUrl?: string; count?: number } | null
  const videoUrl = body?.videoUrl?.trim()
  if (!videoUrl || !/^https?:\/\//.test(videoUrl)) {
    return NextResponse.json({ error: "缺少合法的 videoUrl" }, { status: 400 })
  }
  const count = Math.min(8, Math.max(1, Math.round(body?.count ?? 4)))

  try {
    const frames = await extractKeyframesFromUrl(videoUrl, { count })
    // 未配 OSS(本地开发)退化为 dataURL,保证功能可用
    if (!process.env.OSS_BUCKET) {
      return NextResponse.json({
        frames: frames.map((f) => ({
          url: `data:image/jpeg;base64,${f.buffer.toString("base64")}`,
          timestampSec: f.timestampSec,
        })),
      })
    }
    const { uploadBuffer } = await import("@/lib/storage/upload")
    const uploaded = await Promise.all(
      frames.map(async (f) => ({
        url: await uploadBuffer(
          storageKeys.projectAsset(projectId, `kf-${crypto.randomUUID()}.jpg`),
          f.buffer,
          { contentType: "image/jpeg", acl: "public-read" },
        ),
        timestampSec: f.timestampSec,
      })),
    )
    return NextResponse.json({ frames: uploaded }, { headers: { "Cache-Control": "no-store" } })
  } catch (e) {
    console.error("[keyframes] 抽取失败", e)
    return NextResponse.json({ error: e instanceof Error ? e.message : "抽帧失败" }, { status: 500 })
  }
}
