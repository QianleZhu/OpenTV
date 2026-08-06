// POST = 视频拆解(脚本清洗):整段视频 → Gemini(画面 + 音轨)→ 制作笔记 Markdown。
// 走 withProjectAi:要调模型,得拿到组织的 Evolink 凭证。
// 视频先截到 15s 再送(与复刻节点同一约定),截断了会在响应里说明。

import { NextResponse } from "next/server"
import { withProjectAi } from "@/lib/credentials/route"
import { extractVideoScript } from "@/lib/video-script/extract"

export const runtime = "nodejs"
// 15s 视频约 4500 token 输入,但完整拆解的输出很长(表格 + 七节),给足时间
export const maxDuration = 600

// 产物是文本,直接回给节点存进画布——不落 OSS,所以用不到 projectId
export const POST = withProjectAi(async (request) => {
  const body = (await request.json().catch(() => null)) as
    | { videoUrl?: string; model?: string; template?: string; prompt?: string }
    | null
  const videoUrl = body?.videoUrl?.trim()
  if (!videoUrl || !/^https?:\/\//.test(videoUrl)) {
    return NextResponse.json({ error: "缺少合法的 videoUrl" }, { status: 400 })
  }

  try {
    const result = await extractVideoScript({
      videoUrl,
      model: body?.model,
      // 拆什么由模板决定(通用 / 穿搭复刻 / 短剧…),见 lib/video-script/templates.ts
      template: body?.template,
      // 用户在节点上改过的提示词;空则回落该模板的默认文案
      prompt: typeof body?.prompt === "string" ? body.prompt : undefined,
    })
    return NextResponse.json(result, { headers: { "Cache-Control": "no-store" } })
  } catch (e) {
    console.error("[video-script] 拆解失败", e)
    return NextResponse.json({ error: e instanceof Error ? e.message : "拆解失败,请重试" }, { status: 500 })
  }
})
