import { NextRequest, NextResponse } from "next/server"

import { prisma } from "@/lib/db"
import { requireProjectAccess } from "@/lib/projects/access"
import { enqueueProjectWrite, submitBatch } from "@/lib/canvas/submit"
import { publishCanvas } from "@/lib/canvas/events"
import { batchSchema } from "@/lib/canvas/delta-schema"

type Context = { params: Promise<{ projectId: string }> }

/// 画布普通编辑按记录合并，原批重试优先于版本比较。
export async function PATCH(request: NextRequest, { params }: Context) {
  const { projectId } = await params
  const gate = await requireProjectAccess(request, projectId)
  if (!gate.ok) return gate.response
  // 登录失效后换了账号时不能以新身份发送旧用户的本地批次。
  const editor = request.headers.get("x-canvas-user")
  if (editor && editor !== gate.session.user.id) return NextResponse.json({ error: "请重新登录原账号" }, { status: 401 })
  const parsed = batchSchema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: "画布增量不合法" }, { status: 400 })
  const { body, status } = await submitBatch(projectId, gate.session.user.id, parsed.data)
  return NextResponse.json(body, { status })
}

/// 按项目权限读取同步基线。
export async function GET(request: NextRequest, { params }: Context) {
  const { projectId } = await params
  const gate = await requireProjectAccess(request, projectId)
  if (!gate.ok) return gate.response
  const row = await prisma.canvas.findUnique({ where: { projectId } })
  return NextResponse.json({ graph: row?.graph, version: row?.updatedAt ?? null, lastBatchId: row?.lastBatchId ?? null })
}

/// 整图导入保留无版本覆盖入口，任何覆盖都使旧批次确认失效。
export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ projectId: string }> },
) {
  const { projectId } = await params
  const gate = await requireProjectAccess(request, projectId)
  if (!gate.ok) return gate.response

  const body = (await request.json().catch(() => null)) as
    | { graph?: unknown; baseVersion?: string | null }
    | null
  const graph = body?.graph
  if (!graph || typeof graph !== "object") {
    return NextResponse.json({ error: "graph 不合法" }, { status: 400 })
  }

  const emptyBatch = { batchId: "put:" + Date.now(), baseVersion: body?.baseVersion ?? null,
    nodes: { upsert: [], remove: [] }, edges: { upsert: [], remove: [] } }
  return enqueueProjectWrite(projectId, async () => {
    if (body?.baseVersion != null) {
      if (!Number.isFinite(Date.parse(body.baseVersion))) return NextResponse.json({ error: "版本不合法" }, { status: 400 })
      // 整图导入也必须遵守调用者提供的版本。
      const updatedAt = new Date(Math.max(Date.now(), Date.parse(body.baseVersion) + 1))
      const { count } = await prisma.canvas.updateMany({
        where: { projectId, updatedAt: new Date(body.baseVersion) },
        data: { graph, updatedAt, lastBatchId: null },
      })
      if (!count) return NextResponse.json({ error: "画布已更新" }, { status: 409 })
      const version = updatedAt.toISOString()
      publishCanvas(projectId, version, emptyBatch, gate.session.user.id)
      return NextResponse.json({ ok: true, version })
    }
    const saved = await prisma.canvas.upsert({
      where: { projectId },
      update: { graph, lastBatchId: null },
      create: { projectId, graph },
    })
    const version = saved.updatedAt.toISOString()
    publishCanvas(projectId, version, emptyBatch, gate.session.user.id)
    return NextResponse.json({ ok: true, version })
  })
}
