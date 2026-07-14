import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"
import { auth } from "@/lib/auth"
import { prisma } from "@/lib/db"
import { findAccessibleRun } from "@/lib/workflow/run-access"
import { workflowGraphSchema } from "@/lib/workflow/graph"
import { resolvePortType } from "@/lib/workflow/node-catalog"
import { getWorkflowNode } from "@/lib/workflow/nodes/registry"
import { createPromotedAsset } from "@/lib/assets/store"

const body = z.object({
  nodeId: z.string().min(1),
  port: z.string().min(1),
})

/// 人工保存到素材库:把某运行某节点某端口的产物(需带 url)提升为 Asset。
/// 人工审查门——管线不会自动建库,只有点了「保存」才落素材库。
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ runId: string }> },
) {
  const session = await auth.api.getSession({ headers: request.headers })
  if (!session) return NextResponse.json({ error: "未登录" }, { status: 401 })

  const { runId } = await params
  const access = await findAccessibleRun(runId, session.user.id)
  if (!access) return NextResponse.json({ error: "运行不存在或无权访问" }, { status: 404 })

  const parsed = body.safeParse(await request.json().catch(() => ({})))
  if (!parsed.success) return NextResponse.json({ error: "参数不合法" }, { status: 400 })
  const { nodeId, port } = parsed.data

  const run = await prisma.workflowRun.findUnique({
    where: { id: runId },
    select: { projectId: true, contentObjectId: true, graphSnapshot: true },
  })
  if (!run) return NextResponse.json({ error: "运行不存在" }, { status: 404 })

  const step = await prisma.runStep.findUnique({
    where: { runId_nodeId: { runId, nodeId } },
    select: { output: true, nodeType: true },
  })
  const value = (step?.output as Record<string, unknown> | null)?.[port]
  const media = value && typeof value === "object" ? (value as { url?: unknown; storageKey?: unknown }) : {}
  const url = media.url
  if (typeof url !== "string" || !/^(https?:\/\/|\/)/.test(url)) {
    return NextResponse.json({ error: "该产物没有可保存的地址" }, { status: 400 })
  }
  // OSS 转存产物带 storageKey;非 OSS(临时/本地)产物退回用 url 作键,保证非空
  const storageKey = typeof media.storageKey === "string" ? media.storageKey : url

  // kind 由节点输出端口类型推断(image/video/audio…),失败退回 "file"
  let kind = "file"
  const graph = workflowGraphSchema.safeParse(run.graphSnapshot)
  if (graph.success) {
    const node = graph.data.nodes.find((n) => n.id === nodeId)
    const spec = node && getWorkflowNode(node.type)?.outputs.find((p) => p.name === port)
    if (spec) kind = resolvePortType(spec, node?.config)
  }

  const asset = await createPromotedAsset(
    {
      projectId: run.projectId,
      createdById: session.user.id,
      kind,
      url,
      storageKey,
      runId,
      nodeId,
      contentObjectId: run.contentObjectId ?? null,
    },
    prisma,
  )

  return NextResponse.json({ id: asset.id, kind }, { status: 201 })
}
