// 规划 Agent 的每项目配置端点。
// GET = 当前配置(无记录返回默认);PUT = 合并补丁后 upsert,返回规整后的完整配置。

import { NextRequest, NextResponse } from "next/server"
import { auth } from "@/lib/auth"
import { findAccessibleProject } from "@/lib/workflow/project-access"
import { getAgentConfig, upsertAgentConfig } from "@/lib/agent/config-store"
import type { AgentConfigData } from "@/lib/agent/config"

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ projectId: string }> },
) {
  const session = await auth.api.getSession({ headers: request.headers })
  if (!session) return NextResponse.json({ error: "未登录" }, { status: 401 })

  const { projectId } = await params
  const project = await findAccessibleProject(projectId, session.user.id)
  if (!project) return NextResponse.json({ error: "项目不存在或无权访问" }, { status: 404 })

  const config = await getAgentConfig(projectId, session.user.id)
  return NextResponse.json({ config }, { headers: { "Cache-Control": "private, no-store" } })
}

export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ projectId: string }> },
) {
  const session = await auth.api.getSession({ headers: request.headers })
  if (!session) return NextResponse.json({ error: "未登录" }, { status: 401 })

  const { projectId } = await params
  const project = await findAccessibleProject(projectId, session.user.id)
  if (!project) return NextResponse.json({ error: "项目不存在或无权访问" }, { status: 404 })

  const patch = (await request.json().catch(() => null)) as Partial<AgentConfigData> | null
  if (!patch || typeof patch !== "object") {
    return NextResponse.json({ error: "参数不合法" }, { status: 400 })
  }
  // 仅接受已知键;upsert 内部会规整(夹取范围、过滤未知工具名)
  const config = await upsertAgentConfig(projectId, session.user.id, {
    model: patch.model,
    thinking: patch.thinking,
    temperature: patch.temperature,
    maxTurns: patch.maxTurns,
    instructions: patch.instructions,
    tools: patch.tools,
    enabledSkillIds: patch.enabledSkillIds,
  })
  return NextResponse.json({ config })
}
