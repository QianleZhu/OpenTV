// 删除会话:DELETE .../chat/sessions/[sessionId](硬删,消息级联删除)。

import { NextRequest, NextResponse } from "next/server"
import { prisma } from "@/lib/db"
import { requireProjectAccess } from "@/lib/projects/access"
import { deleteSession } from "@/lib/chat/store"

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ projectId: string; sessionId: string }> },
) {
  const { projectId, sessionId } = await params
  const gate = await requireProjectAccess(request, projectId)
  if (!gate.ok) return gate.response

  const deleted = await deleteSession(sessionId, projectId, prisma)
  if (!deleted) return NextResponse.json({ error: "会话不存在" }, { status: 404 })
  return NextResponse.json({ id: deleted.id })
}
