// POST = 独立图片节点的 AI 生图:prompt(+ 可选参考图/尺寸/模型)→ 生图 → OSS → 返回 url。

import { NextRequest, NextResponse } from "next/server"
import { auth } from "@/lib/auth"
import { findAccessibleProject } from "@/lib/workflow/project-access"
import { generateAssetImage } from "@/lib/script/asset-image"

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
    | { prompt?: string; model?: string; imageUrls?: string[]; size?: string; resolution?: string }
    | null
  const prompt = body?.prompt?.trim()
  if (!prompt) return NextResponse.json({ error: "提示词不能为空" }, { status: 400 })

  try {
    const url = await generateAssetImage(projectId, {
      prompt,
      model: body?.model,
      imageUrls: Array.isArray(body?.imageUrls) ? body.imageUrls : undefined,
      size: body?.size,
      resolution: body?.resolution,
    })
    return NextResponse.json({ url }, { headers: { "Cache-Control": "no-store" } })
  } catch (e) {
    console.error("[gen-image] 生成失败", e)
    return NextResponse.json({ error: e instanceof Error ? e.message : "生成失败,请重试" }, { status: 500 })
  }
}
