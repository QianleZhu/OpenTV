// 页面「从蓝图新建工作流」用:列出可从内容一键实例化的蓝图预设。
// 只回元数据(名/说明/所属技能包),不含 build 逻辑;实例化走 POST /workflows { preset }。

import { NextRequest, NextResponse } from "next/server"
import { auth } from "@/lib/auth"
import { findAccessibleProject } from "@/lib/workflow/project-access"
import { listPagePresets } from "@/lib/agent/skills"

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ projectId: string }> },
) {
  const session = await auth.api.getSession({ headers: request.headers })
  if (!session) return NextResponse.json({ error: "未登录" }, { status: 401 })

  const { projectId } = await params
  const project = await findAccessibleProject(projectId, session.user.id)
  if (!project) {
    return NextResponse.json({ error: "项目不存在或无权访问" }, { status: 404 })
  }

  return NextResponse.json(
    { presets: listPagePresets() },
    { headers: { "Cache-Control": "private, no-store" } },
  )
}
