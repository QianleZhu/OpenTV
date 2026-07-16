// 会话列表 / 新对话。
// GET  = 项目下会话列表(按最近活跃排序,供前端切换)
// POST = 创建一个新会话(updatedAt 最新 → 自动成为默认会话,GET/POST 即刻指向它)。

import { NextRequest, NextResponse } from "next/server"
import { auth } from "@/lib/auth"
import { prisma } from "@/lib/db"
import { findAccessibleProject } from "@/lib/workflow/project-access"
import { createSession, listSessions } from "@/lib/chat/store"

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ projectId: string }> },
) {
  const session = await auth.api.getSession({ headers: request.headers })
  if (!session) return NextResponse.json({ error: "未登录" }, { status: 401 })

  const { projectId } = await params
  const project = await findAccessibleProject(projectId, session.user.id)
  if (!project) return NextResponse.json({ error: "项目不存在或无权访问" }, { status: 404 })

  const sessions = await listSessions(projectId, prisma)
  return NextResponse.json({ sessions }, { headers: { "Cache-Control": "private, no-store" } })
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ projectId: string }> },
) {
  const session = await auth.api.getSession({ headers: request.headers })
  if (!session) return NextResponse.json({ error: "未登录" }, { status: 401 })

  const { projectId } = await params
  const project = await findAccessibleProject(projectId, session.user.id)
  if (!project) return NextResponse.json({ error: "项目不存在或无权访问" }, { status: 404 })

  const created = await createSession(projectId, session.user.id, prisma)
  return NextResponse.json({ sessionId: created.id }, { status: 201 })
}
