// 提示词技巧库(Skills 模块)集合端点:GET 列表(元数据) / POST 新建。
// 与知识库分开;项目内、用户可编辑;Agent 另经 read_skill 按 id 取全文。

import { NextRequest, NextResponse } from "next/server"
import { auth } from "@/lib/auth"
import { prisma } from "@/lib/db"
import { findAccessibleProject } from "@/lib/workflow/project-access"
import { listPromptSkills, createPromptSkill } from "@/lib/skills/store"
import { skillCreateBody } from "@/lib/skills/validation"

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ projectId: string }> },
) {
  const session = await auth.api.getSession({ headers: request.headers })
  if (!session) return NextResponse.json({ error: "未登录" }, { status: 401 })

  const { projectId } = await params
  const project = await findAccessibleProject(projectId, session.user.id)
  if (!project) return NextResponse.json({ error: "项目不存在或无权访问" }, { status: 404 })

  const skills = await listPromptSkills(projectId, prisma)
  return NextResponse.json({ skills }, { headers: { "Cache-Control": "private, no-store" } })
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

  const parsed = skillCreateBody.safeParse(await request.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json(
      { error: "参数不合法", details: parsed.error.issues.map((i) => i.message) },
      { status: 422 },
    )
  }

  const created = await createPromptSkill(
    { projectId, createdById: session.user.id, ...parsed.data },
    prisma,
  )
  return NextResponse.json({ id: created.id }, { status: 201 })
}
