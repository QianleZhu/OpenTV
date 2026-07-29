// POST = 阶段2:为某个资产 AI 生图。用传入 prompt(通常是 asset.imagePrompt)生成 →
// 转存 OSS → 写回该资产 imageUrl(服务端权威,离开也不丢)→ 返回 imageUrl。
// 生成较慢(生图 + 轮询),放长超时。

import { NextRequest, NextResponse } from "next/server"
import { requireProjectAccess } from "@/lib/projects/access"
import { generateAssetImage } from "@/lib/script/asset-image"
import { patchAsset } from "@/lib/script/store"

export const maxDuration = 300

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ projectId: string }> },
) {
  const { projectId } = await params
  const gate = await requireProjectAccess(request, projectId)
  if (!gate.ok) return gate.response

  const body = (await request.json().catch(() => null)) as
    | { nodeId?: string; assetId?: string; prompt?: string; model?: string; imageUrls?: string[] }
    | null
  const nodeId = body?.nodeId?.trim()
  const assetId = body?.assetId?.trim()
  const prompt = body?.prompt?.trim()
  if (!nodeId || !assetId) return NextResponse.json({ error: "缺少 nodeId / assetId" }, { status: 400 })
  if (!prompt) return NextResponse.json({ error: "缺少生图提示词" }, { status: 400 })

  try {
    const imageUrl = await generateAssetImage(projectId, {
      prompt,
      model: body?.model,
      imageUrls: Array.isArray(body?.imageUrls) ? body.imageUrls : undefined,
    })
    await patchAsset(projectId, nodeId, assetId, { imageUrl })
    return NextResponse.json({ imageUrl }, { headers: { "Cache-Control": "no-store" } })
  } catch (e) {
    console.error("[asset-image] 生成失败", e)
    return NextResponse.json({ error: e instanceof Error ? e.message : "生成失败,请重试" }, { status: 500 })
  }
}
