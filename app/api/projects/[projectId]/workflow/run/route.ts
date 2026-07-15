import { NextRequest, NextResponse } from "next/server"
import type { Prisma } from "@prisma/client"
import { z } from "zod"
import { auth } from "@/lib/auth"
import { prisma } from "@/lib/db"
import { validateGraph, workflowGraphSchema } from "@/lib/workflow/graph"
import { findAccessibleProject } from "@/lib/workflow/project-access"
import { resolveWorkflowId } from "@/lib/workflow/project-workflows"
import { getContentObject } from "@/lib/content/store"
import { getProjectAsset } from "@/lib/assets/store"
import { selectDataAtPath } from "@/lib/content/select"
import { CONTENT_SLICE_KEY } from "@/lib/workflow/nodes/content-input"
import { ASSET_SLICE_KEY, resolveAssetSlices } from "@/lib/workflow/nodes/asset-ref"
import { executeRun } from "@/lib/workflow/engine/executor"

const runInputSchema = z.object({
  topic: z.string().trim().max(120).optional(),
  /// content_input 迭代数组时,本次运行取第几项(系列生产按集递增)
  itemIndex: z.number().int().min(0).optional(),
})

/// 触发一次运行:快照当前图 + 输入参数,进程内异步执行(D3)
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ projectId: string }> },
) {
  const session = await auth.api.getSession({ headers: request.headers })
  if (!session) {
    return NextResponse.json({ error: "未登录" }, { status: 401 })
  }

  const { projectId } = await params
  const project = await findAccessibleProject(projectId, session.user.id)
  if (!project) {
    return NextResponse.json({ error: "项目不存在或无权访问" }, { status: 404 })
  }

  const parsed = runInputSchema.safeParse(await request.json().catch(() => ({})))
  if (!parsed.success) {
    return NextResponse.json({ error: "输入参数不合法" }, { status: 400 })
  }

  const workflowId = await resolveWorkflowId(
    { projectId, requestedId: request.nextUrl.searchParams.get("workflowId") },
    prisma,
  )
  if (!workflowId) {
    return NextResponse.json({ error: "工作流不存在" }, { status: 404 })
  }
  const workflow = await prisma.workflowDefinition.findUnique({
    where: { id: workflowId },
    select: { id: true, graph: true },
  })
  if (!workflow) {
    return NextResponse.json({ error: "工作流不存在" }, { status: 404 })
  }

  /* 同一工作流同时只允许一个进行中的 run */
  const active = await prisma.workflowRun.findFirst({
    where: { workflowDefinitionId: workflow.id, status: { in: ["queued", "running"] } },
    select: { id: true },
  })
  if (active) {
    return NextResponse.json(
      { error: "已有正在进行的运行,请先等它结束或取消", runId: active.id },
      { status: 409 },
    )
  }

  /* 快照校验:画布保存时已校验过,这里兜底(手改库等场景) */
  const graph = workflowGraphSchema.safeParse(workflow.graph)
  if (!graph.success) {
    return NextResponse.json({ error: "工作流图结构不合法" }, { status: 422 })
  }
  const validation = validateGraph(graph.data)
  if (!validation.ok) {
    return NextResponse.json(
      { error: "工作流连线校验未通过,请先修复画布", details: validation.errors },
      { status: 422 },
    )
  }

  /* 内容绑定:解析每个 content_input 绑定的切片,按 nodeId 塞进 inputParams
     (D7:跨运行信息只走输入),并在 run 上留痕主来源。绑定的对象缺失则直接拒绝。 */
  const inputParams: Record<string, unknown> = { topic: parsed.data.topic ?? "" }
  const contentSlices: Record<string, unknown> = {}
  let contentObjectId: string | null = null
  let itemSelector: Prisma.InputJsonValue | undefined

  for (const node of graph.data.nodes) {
    if (node.type !== "content_input") continue
    const boundId =
      typeof node.config?.contentObjectId === "string" ? node.config.contentObjectId : null
    if (!boundId) continue // 未绑定的 content_input 会在执行时报错

    const object = await getContentObject(projectId, boundId, prisma)
    if (!object) {
      return NextResponse.json(
        { error: "内容输入节点绑定的内容对象不存在或已删除,请重新绑定" },
        { status: 422 },
      )
    }
    const path = typeof node.config?.selectorPath === "string" ? node.config.selectorPath : ""
    const iterate = node.config?.iterate === true
    const index = iterate ? parsed.data.itemIndex ?? 0 : undefined
    contentSlices[node.id] = selectDataAtPath(object.data, path, index) ?? null
    // 主来源留痕(取第一个绑定的);多来源的完整消费在 __content map 里
    if (!contentObjectId) {
      contentObjectId = object.id
      itemSelector = { path, index: index ?? null }
    }
  }
  if (Object.keys(contentSlices).length > 0) {
    inputParams[CONTENT_SLICE_KEY] = contentSlices
  }

  /* 素材绑定:解析每个素材节点绑定的素材成 URL,按 nodeId 塞进 inputParams。
     绑定的素材缺失(被删/无 URL)则直接拒绝,避免运行到一半才炸。 */
  const { slices: assetSlices, missing: missingAssets } = await resolveAssetSlices(
    graph.data.nodes,
    (assetId) => getProjectAsset(projectId, assetId, prisma),
  )
  if (missingAssets.length > 0) {
    return NextResponse.json(
      { error: "素材节点绑定的素材不存在或已删除,请重新选择素材" },
      { status: 422 },
    )
  }
  if (Object.keys(assetSlices).length > 0) {
    inputParams[ASSET_SLICE_KEY] = assetSlices
  }

  const run = await prisma.workflowRun.create({
    data: {
      workflowDefinitionId: workflow.id,
      projectId,
      status: "queued",
      inputParams: inputParams as Prisma.InputJsonValue,
      graphSnapshot: graph.data as Prisma.InputJsonValue,
      contentObjectId,
      ...(itemSelector !== undefined ? { itemSelector } : {}),
      createdById: session.user.id,
    },
    select: { id: true },
  })

  // 进程内异步执行,不阻塞响应;进度经 SSE 推送,DB 为唯一事实源
  void executeRun(run.id, prisma).catch((error) => {
    console.error(`工作流运行 ${run.id} 异常退出:`, error)
  })

  return NextResponse.json({ runId: run.id }, { status: 201 })
}
