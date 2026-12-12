// POST = 阶段2:为某个资产 AI 生图。用传入 prompt(通常是 asset.imagePrompt)生成 →
// 转存 OSS → 写回该资产 imageUrl(服务端权威,离开也不丢)→ 返回 imageUrl。
// 生成较慢(生图 + 轮询),放长超时。

import { NextResponse } from "next/server"
import { withProjectAi } from "@/lib/credentials/route"
import { generateAssetImage } from "@/lib/script/asset-image"
import { IMAGE_GENERATING_WINDOW_MS, isGenerating } from "@/lib/script/generating"
import { getStoryboard, patchAsset } from "@/lib/script/store"

export const maxDuration = 300

export const POST = withProjectAi(async (request, { projectId }) => {
  const body = (await request.json().catch(() => null)) as
    | { nodeId?: string; assetId?: string; prompt?: string; model?: string; imageUrls?: string[]; size?: string; resolution?: string }
    | null
  const nodeId = body?.nodeId?.trim()
  const assetId = body?.assetId?.trim()
  const prompt = body?.prompt?.trim()
  if (!nodeId || !assetId) return NextResponse.json({ error: "缺少 nodeId / assetId" }, { status: 400 })
  if (!prompt) return NextResponse.json({ error: "缺少生图提示词" }, { status: 400 })

  // 生成中标记持久化 + 重复触发闸门:刷新页面后 spinner 靠轮询找回,重复点这里拒掉(不重复扣钱)
  const record = await getStoryboard(projectId, nodeId)
  const asset = record?.assets.find((a) => a.id === assetId)
  if (!record || !asset) return NextResponse.json({ error: "资产不存在" }, { status: 404 })
  if (isGenerating(asset.generatingAt, IMAGE_GENERATING_WINDOW_MS))
    return NextResponse.json({ error: "这张设定图正在生成中(刷新页面也不会丢),稍等片刻" }, { status: 409 })
  await patchAsset(projectId, nodeId, assetId, { generatingAt: new Date().toISOString() })

  try {
    const imageUrl = await generateAssetImage(
      projectId,
      {
        prompt,
        model: body?.model,
        size: body?.size,
        resolution: body?.resolution,
        imageUrls: Array.isArray(body?.imageUrls) ? body.imageUrls : undefined,
      },
      // 任务创建成功即持久化 taskId(resolve 对账用,约定见 video 路由)
      async (taskId) => {
        await patchAsset(projectId, nodeId, assetId, { generatingTaskId: taskId })
      },
    )
    await patchAsset(projectId, nodeId, assetId, { imageUrl, generatingAt: null, generatingTaskId: null })
    return NextResponse.json({ imageUrl }, { headers: { "Cache-Control": "no-store" } })
  } catch (e) {
    await patchAsset(projectId, nodeId, assetId, { generatingAt: null, generatingTaskId: null }).catch(() => {})
    console.error("[asset-image] 生成失败", e)
    return NextResponse.json({ error: e instanceof Error ? e.message : "生成失败,请重试" }, { status: 500 })
  }
})
