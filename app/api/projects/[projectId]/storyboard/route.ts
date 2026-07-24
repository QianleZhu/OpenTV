// POST = 脚本节点阶段1:剧本 → LangGraph 多步生成(提炼资产→分镜→校对→修订)。
// 返回 { assets, shots }。生成较慢(串多次模型调用),放长超时上限;结果不缓存。

import { NextRequest, NextResponse } from "next/server"
import { auth } from "@/lib/auth"
import { findAccessibleProject } from "@/lib/workflow/project-access"
import { generateStoryboard } from "@/lib/script/storyboard"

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
    | { script?: string; instruction?: string; model?: string }
    | null
  const script = body?.script?.trim()
  if (!script) return NextResponse.json({ error: "剧本不能为空" }, { status: 400 })

  try {
    const result = await generateStoryboard({
      script,
      instruction: body?.instruction,
      model: body?.model,
    })
    if (result.shots.length === 0) {
      return NextResponse.json({ error: "未能从剧本生成分镜,请补充更多剧情细节" }, { status: 422 })
    }
    return NextResponse.json(result, { headers: { "Cache-Control": "no-store" } })
  } catch (e) {
    console.error("[storyboard] 生成失败", e)
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "生成失败,请重试" },
      { status: 500 },
    )
  }
}
