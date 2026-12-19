import { NextRequest, NextResponse } from "next/server"
import { Prisma } from "@prisma/client"
import { prisma } from "@/lib/db"
import { requireProjectAccess } from "@/lib/projects/access"
import { mergeGraph, type Graph } from "@/lib/canvas/delta"
import { batchSchema } from "@/lib/canvas/delta-schema"

type Context = { params: Promise<{ projectId: string }> }

/// 同一批重试返回原版本；不同批次必须重新加载，不能覆盖后来的编辑。
async function resolveMiss(projectId: string, batchId: string | null) {
  const current = await prisma.canvas.findUnique({ where: { projectId }, select: { updatedAt: true, lastBatchId: true } })
  const version = current?.updatedAt.toISOString()
  if (batchId && current?.lastBatchId === batchId) return NextResponse.json({ version, batchId })
  return NextResponse.json({ error: "画布已在其它地方被修改", version }, { status: 409 })
}

/// 版本条件和更新在同一句 SQL 中执行，返回本次写入的时间。
async function commit(projectId: string, graph: Prisma.InputJsonValue, base: string | null, batchId: string | null) {
  if (base === null) {
    try {
      const created = await prisma.canvas.create({ data: { projectId, graph, lastBatchId: batchId } })
      return NextResponse.json({ version: created.updatedAt.toISOString(), batchId })
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") return resolveMiss(projectId, batchId)
      throw error
    }
  }
  const updatedAt = new Date(Math.max(Date.now(), Date.parse(base) + 1))
  const { count } = await prisma.canvas.updateMany({
    where: { projectId, updatedAt: new Date(base) },
    data: { graph, updatedAt, lastBatchId: batchId },
  })
  if (!count) return resolveMiss(projectId, batchId)
  return NextResponse.json({ ok: true, version: updatedAt.toISOString(), batchId })
}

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
  const batch = parsed.data
  const row = await prisma.canvas.findUnique({ where: { projectId } })
  if (row?.lastBatchId === batch.batchId) {
    return NextResponse.json({ version: row.updatedAt.toISOString(), batchId: batch.batchId })
  }
  if ((row?.updatedAt.toISOString() ?? null) !== batch.baseVersion) return resolveMiss(projectId, batch.batchId)
  let graph: Graph
  try {
    graph = mergeGraph((row?.graph ?? { nodes: [], edges: [] }) as unknown as Graph, batch)
  } catch {
    return NextResponse.json({ error: "画布顺序或连线不合法" }, { status: 400 })
  }
  return commit(projectId, graph as unknown as Prisma.InputJsonValue, batch.baseVersion, batch.batchId)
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

  if (body?.baseVersion != null) {
    if (!Number.isFinite(Date.parse(body.baseVersion))) return NextResponse.json({ error: "版本不合法" }, { status: 400 })
    return commit(projectId, graph, body.baseVersion, null)
  }
  const saved = await prisma.canvas.upsert({
    where: { projectId },
    update: { graph, lastBatchId: null },
    create: { projectId, graph },
  })
  return NextResponse.json({ ok: true, version: saved.updatedAt.toISOString() })
}
