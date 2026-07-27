// POST = 阶段3:为某个分镜合成最终提示词(分镜图提示词 + 视频运动提示词)。
// 生成后服务端写回该分镜(patchShot,并发安全)→ 返回两段提示词。
// 技巧:body.skills(compose 步技巧 id)缺省时回落「默认风格(预置优先)」的 compose 捆绑。

import { NextRequest, NextResponse } from "next/server"
import { auth } from "@/lib/auth"
import { prisma } from "@/lib/db"
import { findAccessibleProject } from "@/lib/workflow/project-access"
import { resolveActiveOrganization } from "@/lib/active-org"
import { getPromptSkill } from "@/lib/skills/store"
import { ensureOrgPresets, getDefaultStyleSkillIds } from "@/lib/script/styles/store"
import { getStoryboard, patchShot } from "@/lib/script/store"
import { composeShotPrompts } from "@/lib/script/compose"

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
    | { nodeId?: string; shotId?: string; model?: string; skills?: string[] }
    | null
  const nodeId = body?.nodeId?.trim()
  const shotId = body?.shotId?.trim()
  if (!nodeId || !shotId) return NextResponse.json({ error: "缺少 nodeId / shotId" }, { status: 400 })

  const record = await getStoryboard(projectId, nodeId)
  const shot = record?.shots.find((s) => s.id === shotId)
  if (!record || !shot) return NextResponse.json({ error: "分镜不存在" }, { status: 404 })

  // compose 步技巧:选中 id → body;没选回落默认风格捆绑
  const organizationId = await resolveActiveOrganization(
    { userId: session.user.id, activeOrganizationId: session.session.activeOrganizationId },
    prisma,
  )
  let skills: string[] | undefined
  if (organizationId) {
    await ensureOrgPresets(organizationId, session.user.id)
    const ids = body?.skills?.length
      ? body.skills
      : ((await getDefaultStyleSkillIds(organizationId))?.compose ?? [])
    if (ids.length) {
      const rows = await Promise.all(ids.map((id) => getPromptSkill(organizationId, id, prisma)))
      const bodies = rows.map((r) => r?.body).filter((b): b is string => !!b && b.trim().length > 0)
      if (bodies.length) skills = bodies
    }
  }

  try {
    const { imagePrompt, videoPrompt } = await composeShotPrompts({
      shot,
      assets: record.assets,
      model: body?.model ?? record.model ?? undefined,
      skills,
    })
    await patchShot(projectId, nodeId, shotId, { imagePrompt, videoPrompt })
    return NextResponse.json({ imagePrompt, videoPrompt }, { headers: { "Cache-Control": "no-store" } })
  } catch (e) {
    console.error("[compose] 合成失败", e)
    return NextResponse.json({ error: e instanceof Error ? e.message : "合成失败,请重试" }, { status: 500 })
  }
}
