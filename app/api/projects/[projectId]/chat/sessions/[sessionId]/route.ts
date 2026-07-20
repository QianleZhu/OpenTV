// 删除会话:DELETE .../chat/sessions/[sessionId](硬删,消息级联删除)。

import { NextRequest, NextResponse } from "next/server"
import { auth } from "@/lib/auth"
import { prisma } from "@/lib/db"
import { findAccessibleProject } from "@/lib/workflow/project-access"
import { deleteSession } from "@/lib/chat/store"

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ projectId: string; sessionId: string }> },
) {
  const session = await auth.api.getSession({ headers: request.headers })
  if (!session) return NextResponse.json({ error: "未登录" }, { status: 401 })

  const { projectId, sessionId } = await params
  const project = await findAccessibleProject(projectId, session.user.id)
  if (!project) return NextResponse.json({ error: "项目不存在或无权访问" }, { status: 404 })

  const deleted = await deleteSession(sessionId, projectId, prisma)
  if (!deleted) return NextResponse.json({ error: "会话不存在" }, { status: 404 })
  return NextResponse.json({ id: deleted.id })
}
