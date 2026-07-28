// POST = 生成某个分镜的「分镜图」:imagePrompt(@资产名→@图片N 锚定)+ 资产图作参考(img2img 锁形象)
// → 生图 → 转存 OSS → patchShot 写回 frameUrl。

import { NextRequest, NextResponse } from "next/server"
import { auth } from "@/lib/auth"
import { findAccessibleProject } from "@/lib/workflow/project-access"
import { generateAssetImage } from "@/lib/script/asset-image"
import { anchorPrompt, collectAssetRefs, refUrls } from "@/lib/script/refs"
import { getStoryboard, patchShot } from "@/lib/script/store"

export const maxDuration = 300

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
    | { nodeId?: string; shotId?: string; model?: string; size?: string; resolution?: string }
    | null
  const nodeId = body?.nodeId?.trim()
  const shotId = body?.shotId?.trim()
  if (!nodeId || !shotId) return NextResponse.json({ error: "缺少 nodeId / shotId" }, { status: 400 })

  const record = await getStoryboard(projectId, nodeId)
  const shot = record?.shots.find((s) => s.id === shotId)
  if (!record || !shot) return NextResponse.json({ error: "分镜不存在" }, { status: 404 })
  const prompt = shot.imagePrompt?.trim()
  if (!prompt) return NextResponse.json({ error: "该分镜还没有分镜图提示词,请先在阶段3 合成" }, { status: 400 })

  try {
    const refs = collectAssetRefs(prompt, record.assets)
    const frameUrl = await generateAssetImage(projectId, {
      prompt: anchorPrompt(prompt, refs),
      model: body?.model,
      imageUrls: refUrls(refs),
      size: body?.size,
      resolution: body?.resolution,
    })
    await patchShot(projectId, nodeId, shotId, { frameUrl })
    return NextResponse.json({ frameUrl }, { headers: { "Cache-Control": "no-store" } })
  } catch (e) {
    console.error("[frame] 生成失败", e)
    return NextResponse.json({ error: e instanceof Error ? e.message : "生成失败,请重试" }, { status: 500 })
  }
}
