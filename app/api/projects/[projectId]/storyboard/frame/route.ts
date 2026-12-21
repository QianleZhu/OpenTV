import { ProviderTaskFailed } from "@/lib/ai/gateway"
import { EditConflict } from "@/lib/canvas/merge-fields"
// POST = 生成某个分镜的「分镜图」:imagePrompt(@资产名→@图片N 锚定)+ 资产图作参考(img2img 锁形象)
// → 生图 → 转存 OSS → patchShot 写回 frameUrl。

import { NextResponse } from "next/server"
import { withProjectAi } from "@/lib/credentials/route"
import { generateAssetImage } from "@/lib/script/asset-image"
import { IMAGE_GENERATING_WINDOW_MS, isGenerating } from "@/lib/script/generating"
import { resolveLooks } from "@/lib/script/looks"
import { anchorPrompt, refUrls } from "@/lib/script/refs"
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
  if (shot.frameTaskId || isGenerating(shot.frameGeneratingAt, IMAGE_GENERATING_WINDOW_MS))
    return NextResponse.json({ error: "这格分镜图正在生成中(刷新页面也不会丢),稍等片刻" }, { status: 409 })
  // 领取任务时校验读取到的标记，只有一个并发请求可以提交给供应商。
  const started = new Date().toISOString()
  let submitted = false
  try {
    await patchShot(projectId, nodeId, shotId, { frameGeneratingAt: started, frameTaskId: null },
      { frameGeneratingAt: shot.frameGeneratingAt, frameTaskId: shot.frameTaskId })
    const { refs, missing } = resolveLooks(shot, record.assets, prompt)
    if (missing.length) throw new Error(`缺少造型图 ${missing.join("、")}`)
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
      async (taskId) => {
        await patchShot(projectId, nodeId, shotId, { frameTaskId: taskId }, { frameGeneratingAt: started })
        submitted = true
      },
    )
    await patchShot(projectId, nodeId, shotId, { frameUrl, frameGeneratingAt: null, frameTaskId: null }, { frameGeneratingAt: started })
    return NextResponse.json({ frameUrl }, { headers: { "Cache-Control": "no-store" } })
  } catch (e) {
    if (e instanceof EditConflict) return NextResponse.json({ error: e.message }, { status: 409 })
    // 已受理的任务遇到轮询超时或转存异常，保留任务号供对账继续查询。
    if (!submitted || e instanceof ProviderTaskFailed) {
      await patchShot(projectId, nodeId, shotId, { frameGeneratingAt: null, frameTaskId: null }, { frameGeneratingAt: started }).catch(() => {})
    }
    console.error("[frame] 生成失败", e)
    return NextResponse.json({ error: e instanceof Error ? e.message : "生成失败,请重试" }, { status: 500 })
  }
})
