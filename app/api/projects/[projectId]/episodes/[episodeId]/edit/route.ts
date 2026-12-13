// 读取、首次初始化和保存当前集的剪辑稿。
import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"
import { requireProjectAccess } from "@/lib/projects/access"
import { editDocSchema } from "@/lib/workflow/edit-schema"
import { openEdit, readEdit, saveEdit } from "@/lib/workflow/edit-store"

type Context = { params: Promise<{ projectId: string; episodeId: string }> }
const saveSchema = z.object({ revision: z.int().positive(), doc: editDocSchema })

// 已有剪辑稿可直接读取。
export async function GET(request: NextRequest, { params }: Context) {
  const { projectId, episodeId } = await params
  const gate = await requireProjectAccess(request, projectId)
  if (!gate.ok) return gate.response
  const edit = await readEdit(projectId, episodeId)
  return edit ? NextResponse.json(edit) : NextResponse.json({ error: "剪辑稿不存在" }, { status: 404 })
}

// 从已保存的初稿初始化，重开时返回现有剪辑稿。
export async function POST(request: NextRequest, { params }: Context) {
  const { projectId, episodeId } = await params
  const gate = await requireProjectAccess(request, projectId)
  if (!gate.ok) return gate.response
  const edit = await openEdit(projectId, episodeId)
  return edit ? NextResponse.json(edit) : NextResponse.json({ error: "该集暂无可剪辑内容" }, { status: 404 })
}

// 保存整个已提交操作，失败时保留服务端现有版本。
export async function PUT(request: NextRequest, { params }: Context) {
  const { projectId, episodeId } = await params
  const gate = await requireProjectAccess(request, projectId)
  if (!gate.ok) return gate.response
  const parsed = saveSchema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0].message }, { status: 400 })
  }
  const { doc, revision } = parsed.data
  const result = await saveEdit(projectId, episodeId, revision, doc)
  if (result.count) return NextResponse.json({ revision: revision + 1 })
  const existing = await readEdit(projectId, episodeId)
  return existing
    ? NextResponse.json({ error: "剪辑稿已在另一处更新", revision: existing.revision }, { status: 409 })
    : NextResponse.json({ error: "剪辑稿不存在" }, { status: 404 })
}
