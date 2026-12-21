import { importAsset } from "@/lib/assets/import"
import { NextRequest, NextResponse } from "next/server"
import { prisma } from "@/lib/db"
import { requireProjectAccess } from "@/lib/projects/access"
import { listProjectAssets, listWorkspaceMedia } from "@/lib/assets/store"

export const runtime = "nodejs"

/// 列出项目下的素材(素材库页面 / 素材节点的 assetRef 选择器)
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ projectId: string }> },
) {
  const { projectId } = await params
  const gate = await requireProjectAccess(request, projectId)
  if (!gate.ok) return gate.response

  // 工作区范围从已授权项目取得，客户端只决定是否查看同工作区素材。
  const items = request.nextUrl.searchParams.get("scope") === "workspace"
    ? await listWorkspaceMedia(gate.project.organizationId, prisma)
    : await listProjectAssets(projectId, prisma)
  return NextResponse.json(
    { items: items.map((i) => ({ ...i, createdAt: i.createdAt.toISOString() })) },
    { headers: { "Cache-Control": "private, no-store" } },
  )
}

/// 上传一个本地文件到素材库(图片/视频/音频)→ 传 OSS(公读)→ 落资产记录(source=upload)。
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ projectId: string }> },
) {
  const { projectId } = await params
  const gate = await requireProjectAccess(request, projectId)
  if (!gate.ok) return gate.response
  const { session } = gate

  return importAsset(request, projectId, session.user.id)
}
