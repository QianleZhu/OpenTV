import { NextRequest, NextResponse } from "next/server"
import { auth } from "@/lib/auth"
import { prisma } from "@/lib/db"
import { findAccessibleProject } from "@/lib/workflow/project-access"
import {
  deleteContentObject,
  getContentObject,
  updateContentObject,
  type ContentObjectInput,
} from "@/lib/content/store"
import { contentPatchBody } from "@/lib/content/validation"

async function guard(request: NextRequest, projectId: string) {
  const session = await auth.api.getSession({ headers: request.headers })
  if (!session) return { error: NextResponse.json({ error: "未登录" }, { status: 401 }) }
  const project = await findAccessibleProject(projectId, session.user.id)
  if (!project) {
    return { error: NextResponse.json({ error: "项目不存在或无权访问" }, { status: 404 }) }
  }
  return { ok: true as const }
}

/// 取单个内容对象(含 schema 与 data);content_input 绑定时据此快照输出 schema
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ projectId: string; contentId: string }> },
) {
  const { projectId, contentId } = await params
  const g = await guard(request, projectId)
  if (g.error) return g.error

  const item = await getContentObject(projectId, contentId, prisma)
  if (!item) return NextResponse.json({ error: "内容对象不存在" }, { status: 404 })
  return NextResponse.json({ item }, { headers: { "Cache-Control": "private, no-store" } })
}

/// 更新内容对象
export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ projectId: string; contentId: string }> },
) {
  const { projectId, contentId } = await params
  const g = await guard(request, projectId)
  if (g.error) return g.error

  const parsed = contentPatchBody.safeParse(await request.json().catch(() => ({})))
  if (!parsed.success) {
    return NextResponse.json({ error: "内容对象数据不合法" }, { status: 400 })
  }

  // data 列非空:顶层 null 无意义,归一为 {}(与新建路径一致),避免写坏非空 Json 列
  const patch = { ...parsed.data }
  if (patch.data === null) patch.data = {}

  const updated = await updateContentObject(
    { projectId, id: contentId, patch: patch as Partial<ContentObjectInput> },
    prisma,
  )
  if (!updated) return NextResponse.json({ error: "内容对象不存在" }, { status: 404 })
  return NextResponse.json({ id: updated.id })
}

/// 软删除内容对象
export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ projectId: string; contentId: string }> },
) {
  const { projectId, contentId } = await params
  const g = await guard(request, projectId)
  if (g.error) return g.error

  const deleted = await deleteContentObject({ projectId, id: contentId }, prisma, new Date())
  if (!deleted) return NextResponse.json({ error: "内容对象不存在" }, { status: 404 })
  return NextResponse.json({ id: deleted.id })
}
