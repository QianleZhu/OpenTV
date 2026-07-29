// 会话列表 / 新对话。
// GET  = 项目下会话列表(按最近活跃排序,供前端切换)
// POST = 创建一个新会话(updatedAt 最新 → 自动成为默认会话,GET/POST 即刻指向它)。

import { NextRequest, NextResponse } from "next/server"
import { prisma } from "@/lib/db"
import { requireProjectAccess } from "@/lib/projects/access"
import { createSession, listSessions } from "@/lib/chat/store"

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ projectId: string }> },
) {
  const { projectId } = await params
  const gate = await requireProjectAccess(request, projectId)
  if (!gate.ok) return gate.response

  const sessions = await listSessions(projectId, prisma)
  return NextResponse.json({ sessions }, { headers: { "Cache-Control": "private, no-store" } })
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ projectId: string }> },
) {
  const { projectId } = await params
  const gate = await requireProjectAccess(request, projectId)
  if (!gate.ok) return gate.response
  const { session } = gate

  const created = await createSession(projectId, session.user.id, prisma)
  return NextResponse.json({ sessionId: created.id }, { status: 201 })
}
