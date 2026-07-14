import { NextRequest, NextResponse } from "next/server"
import { auth } from "@/lib/auth"
import { prisma } from "@/lib/db"
import { findAccessibleProject } from "@/lib/workflow/project-access"
import { createContentObject, listContentObjects } from "@/lib/content/store"
import { contentCreateBody } from "@/lib/content/validation"
import type { SchemaFieldRow } from "@/lib/workflow/node-catalog"

/// 列出项目下的内容对象(内容库页面 / content_input 选择器)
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

  const items = await listContentObjects(projectId, prisma)
  return NextResponse.json(
    { items: items.map((i) => ({ ...i, updatedAt: i.updatedAt.toISOString() })) },
    { headers: { "Cache-Control": "private, no-store" } },
  )
}

/// 新建内容对象
export async function POST(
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

  const parsed = contentCreateBody.safeParse(await request.json().catch(() => ({})))
  if (!parsed.success) {
    return NextResponse.json({ error: "内容对象数据不合法" }, { status: 400 })
  }

  const created = await createContentObject(
    {
      projectId,
      createdById: session.user.id,
      name: parsed.data.name,
      kind: parsed.data.kind ?? null,
      description: parsed.data.description ?? null,
      schema: parsed.data.schema as SchemaFieldRow[],
      data: parsed.data.data ?? {},
    },
    prisma,
  )
  return NextResponse.json({ id: created.id }, { status: 201 })
}
