// 单个项目:改名 / 删除。
//   PATCH  {name}  → 重命名
//   DELETE         → 软删除(置 deletedAt;数据都留着,列表按 deletedAt=null 过滤)
// 权限走 requireProjectAccess(组织成员才行),两个动作都记审计。

import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"
import { prisma } from "@/lib/db"
import { jsonError } from "@/lib/http"
import { requireProjectAccess } from "@/lib/projects/access"

const renameSchema = z.object({
  name: z.string().trim().min(1, "名称不能为空").max(60, "名称不能超过 60 个字符"),
})

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ projectId: string }> },
) {
  const { projectId } = await params
  const gate = await requireProjectAccess(request, projectId)
  if (!gate.ok) return gate.response

  const parsed = renameSchema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return jsonError(parsed.error.issues[0]?.message ?? "参数不合法", 400)

  const project = await prisma.project.update({
    where: { id: projectId },
    data: { name: parsed.data.name },
    select: { id: true, name: true },
  })

  await prisma.auditLog.create({
    data: {
      organizationId: gate.project.organizationId,
      actorId: gate.session.user.id,
      action: "project.rename",
      targetType: "Project",
      targetId: projectId,
      metadata: { name: project.name },
    },
  })

  return NextResponse.json(project, { headers: { "Cache-Control": "no-store" } })
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ projectId: string }> },
) {
  const { projectId } = await params
  const gate = await requireProjectAccess(request, projectId)
  if (!gate.ok) return gate.response

  // 软删除:画布图、分镜、素材都还在库里,误删了能捞回来(恢复入口以后再做)
  await prisma.project.update({
    where: { id: projectId },
    data: { deletedAt: new Date() },
  })

  await prisma.auditLog.create({
    data: {
      organizationId: gate.project.organizationId,
      actorId: gate.session.user.id,
      action: "project.delete",
      targetType: "Project",
      targetId: projectId,
      metadata: {},
    },
  })

  return NextResponse.json({ ok: true }, { headers: { "Cache-Control": "no-store" } })
}
