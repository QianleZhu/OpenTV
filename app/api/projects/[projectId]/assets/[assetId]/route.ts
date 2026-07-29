import { NextRequest, NextResponse } from "next/server"
import { prisma } from "@/lib/db"
import { requireProjectAccess } from "@/lib/projects/access"
import { deleteAsset } from "@/lib/assets/store"

/// 从素材库删除一个资产(软删,保留 OSS 原文件)
export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ projectId: string; assetId: string }> },
) {
  const { projectId, assetId } = await params
  const gate = await requireProjectAccess(request, projectId)
  if (!gate.ok) return gate.response

  const deleted = await deleteAsset({ projectId, id: assetId }, prisma, new Date())
  if (!deleted) return NextResponse.json({ error: "资产不存在" }, { status: 404 })
  return NextResponse.json({ id: deleted.id })
}
