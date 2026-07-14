import { NextRequest, NextResponse } from "next/server"
import { auth } from "@/lib/auth"
import { prisma } from "@/lib/db"
import { findAccessibleProject } from "@/lib/workflow/project-access"
import { deleteAsset } from "@/lib/assets/store"

/// 从素材库删除一个资产(软删,保留 OSS 原文件)
export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ projectId: string; assetId: string }> },
) {
  const session = await auth.api.getSession({ headers: request.headers })
  if (!session) return NextResponse.json({ error: "未登录" }, { status: 401 })

  const { projectId, assetId } = await params
  const project = await findAccessibleProject(projectId, session.user.id)
  if (!project) {
    return NextResponse.json({ error: "项目不存在或无权访问" }, { status: 404 })
  }

  const deleted = await deleteAsset({ projectId, id: assetId }, prisma, new Date())
  if (!deleted) return NextResponse.json({ error: "资产不存在" }, { status: 404 })
  return NextResponse.json({ id: deleted.id })
}
