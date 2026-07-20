// 系统提示词预览端点(开发期可见,后期可对普通用户隐藏)。
// GET .../agent/system-prompt?type=film
//   → { types:[{id,name}], selected, systemPrompt }
// types 供 Agent 页的「类型选择器」渲染;systemPrompt 是该 type 装配后的完整系统提示词,供查看面板。
// 只读、不写库;与 chat POST 用同一套 assembleSystemPrompt,所见即 Agent 实际所得。

import { NextRequest, NextResponse } from "next/server"
import { auth } from "@/lib/auth"
import { prisma } from "@/lib/db"
import { findAccessibleProject } from "@/lib/workflow/project-access"
import { AGENT_SKILLS, getSkill } from "@/lib/agent/skills"
import { filmSkill } from "@/lib/agent/skills/film"
import { getAgentConfig } from "@/lib/agent/config-store"
import { assembleSystemPrompt } from "@/lib/agent/system-prompt"
import { buildProjectSummary } from "@/lib/agent/project-summary"

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ projectId: string }> },
) {
  const session = await auth.api.getSession({ headers: request.headers })
  if (!session) return NextResponse.json({ error: "未登录" }, { status: 401 })

  const { projectId } = await params
  const project = await findAccessibleProject(projectId, session.user.id)
  if (!project) return NextResponse.json({ error: "项目不存在或无权访问" }, { status: 404 })

  const typeId = request.nextUrl.searchParams.get("type") ?? ""
  const skill = getSkill(typeId) ?? filmSkill

  const config = await getAgentConfig(projectId, session.user.id)
  const projectSummary = await buildProjectSummary(projectId, prisma)
  const systemPrompt = assembleSystemPrompt({
    skill,
    projectSummary,
    instructions: config.instructions,
  })

  return NextResponse.json(
    {
      types: AGENT_SKILLS.map((s) => ({ id: s.id, name: s.name })),
      selected: skill.id,
      systemPrompt,
    },
    { headers: { "Cache-Control": "private, no-store" } },
  )
}
