// POST = 生成某个分镜的「分镜图」:imagePrompt(@资产名→@图片N 锚定)+ 资产图作参考(img2img 锁形象)
// → 生图 → 转存 OSS → patchShot 写回 frameUrl。

import { NextResponse } from "next/server"
import { withProjectAi } from "@/lib/credentials/route"
import { generateAssetImage } from "@/lib/script/asset-image"
import { IMAGE_GENERATING_WINDOW_MS, isGenerating } from "@/lib/script/generating"
import { anchorPrompt, collectAssetRefs, refUrls } from "@/lib/script/refs"
import { getStoryboard, patchShot } from "@/lib/script/store"

export const maxDuration = 300

export const POST = withProjectAi(async (request, { projectId }) => {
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

  // 生成中标记持久化 + 重复触发闸门(约定见 lib/script/generating.ts)
  if (isGenerating(shot.frameGeneratingAt, IMAGE_GENERATING_WINDOW_MS))
    return NextResponse.json({ error: "这格分镜图正在生成中(刷新页面也不会丢),稍等片刻" }, { status: 409 })
  await patchShot(projectId, nodeId, shotId, { frameGeneratingAt: new Date().toISOString() })

  try {
    const refs = collectAssetRefs(prompt, record.assets)
    const frameUrl = await generateAssetImage(
      projectId,
      {
        prompt: anchorPrompt(prompt, refs),
        model: body?.model,
        imageUrls: refUrls(refs),
        size: body?.size,
        resolution: body?.resolution,
      },
      // 任务创建成功即持久化 taskId(resolve 对账用,约定见 video 路由)
      (taskId) => patchShot(projectId, nodeId, shotId, { frameTaskId: taskId }),
    )
    await patchShot(projectId, nodeId, shotId, { frameUrl, frameGeneratingAt: null, frameTaskId: null })
    return NextResponse.json({ frameUrl }, { headers: { "Cache-Control": "no-store" } })
  } catch (e) {
    await patchShot(projectId, nodeId, shotId, { frameGeneratingAt: null, frameTaskId: null }).catch(() => {})
    console.error("[frame] 生成失败", e)
    return NextResponse.json({ error: e instanceof Error ? e.message : "生成失败,请重试" }, { status: 500 })
  }
})
