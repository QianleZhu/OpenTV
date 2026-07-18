// 触发一次工作流运行(从 run 路由抽出,行为不变):
// 校验图快照 → 解析 content_input 内容切片 + 素材节点切片进 inputParams →
// 建 run 行 → 进程内异步执行。HTTP 路由与 Agent 的 run_workflow 工具共用这一条路径,
// 保证「Agent 触发」与「手动点运行」完全同构。
// 返回判别联合而非抛错:调用方(路由转状态码 / Agent 工具转文字)各自翻译。

import type { Prisma } from "@prisma/client"
import { prisma } from "@/lib/db"
import { validateGraph, workflowGraphSchema, findDanglingRequiredInputs } from "./graph"
import { getContentObject } from "@/lib/content/store"
import { getProjectAsset } from "@/lib/assets/store"
import { selectDataAtPath } from "@/lib/content/select"
import { CONTENT_SLICE_KEY } from "./nodes/content-input"
import { ASSET_SLICE_KEY, resolveAssetSlices } from "./nodes/asset-ref"
import { executeRun } from "./engine/executor"

export type TriggerRunResult =
  | { ok: true; runId: string }
  | { ok: false; status: 404 | 409 | 422; error: string; details?: string[]; runId?: string }

export async function triggerWorkflowRun(input: {
  projectId: string
  workflowId: string
  createdById: string
  topic?: string
  /// content_input 迭代数组时,本次运行取第几项(系列生产按集递增)
  itemIndex?: number
}): Promise<TriggerRunResult> {
  const { projectId, workflowId, createdById } = input

  const workflow = await prisma.workflowDefinition.findUnique({
    where: { id: workflowId },
    select: { id: true, projectId: true, graph: true },
  })
  if (!workflow || workflow.projectId !== projectId) {
    return { ok: false, status: 404, error: "工作流不存在" }
  }

  /* 同一工作流同时只允许一个进行中的 run */
  const active = await prisma.workflowRun.findFirst({
    where: { workflowDefinitionId: workflow.id, status: { in: ["queued", "running"] } },
    select: { id: true },
  })
  if (active) {
    return {
      ok: false,
      status: 409,
      error: "已有正在进行的运行,请先等它结束或取消",
      runId: active.id,
    }
  }

  /* 快照校验:画布保存时已校验过,这里兜底(手改库/Agent 直写等场景) */
  const graph = workflowGraphSchema.safeParse(workflow.graph)
  if (!graph.success) {
    return { ok: false, status: 422, error: "工作流图结构不合法" }
  }
  const validation = validateGraph(graph.data)
  if (!validation.ok) {
    return {
      ok: false,
      status: 422,
      error: "工作流连线校验未通过,请先修复画布",
      details: validation.errors,
    }
  }
  // 必填输入未连线 → 拦在运行前(运行烧真实费用,不能让 prompt 空跑)
  const dangling = findDanglingRequiredInputs(graph.data)
  if (dangling.length > 0) {
    return {
      ok: false,
      status: 422,
      error: "有必填输入未连线,请先在画布补上连线再运行",
      details: dangling,
    }
  }

  /* 内容绑定:解析每个 content_input 绑定的切片,按 nodeId 塞进 inputParams
     (D7:跨运行信息只走输入),并在 run 上留痕主来源。绑定的对象缺失则直接拒绝。 */
  const inputParams: Record<string, unknown> = { topic: input.topic ?? "" }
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
      return {
        ok: false,
        status: 422,
        error: "内容输入节点绑定的内容对象不存在或已删除,请重新绑定",
      }
    }
    const path = typeof node.config?.selectorPath === "string" ? node.config.selectorPath : ""
    const iterate = node.config?.iterate === true
    const index = iterate ? input.itemIndex ?? 0 : undefined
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
    return {
      ok: false,
      status: 422,
      error: "素材节点绑定的素材不存在或已删除,请重新选择素材",
    }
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
      createdById,
    },
    select: { id: true },
  })

  // 进程内异步执行,不阻塞响应;进度经 SSE 推送,DB 为唯一事实源
  void executeRun(run.id, prisma).catch((error) => {
    console.error(`工作流运行 ${run.id} 异常退出:`, error)
  })

  return { ok: true, runId: run.id }
}
