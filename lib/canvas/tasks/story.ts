import { isDeepStrictEqual } from "node:util"
import { Prisma, type CanvasTask } from "@prisma/client"
import { z } from "zod"
import { prisma } from "@/lib/db"
import { resolveVideoSelection } from "@/lib/ai/model-registry"
import { resolveLooks } from "@/lib/script/looks"
import { anchorPrompt, refUrls } from "@/lib/script/refs"
import type { ScriptAsset, Shot } from "@/lib/script/types"
import type { Graph } from "../delta"
import { enqueueCanvas } from "@/lib/workflow/tasks/queue"
import { publishStoryboard } from "../events"
import { taskRequest, taskSummary } from "./store"

export const storyBatch = z.object({
  type: z.literal("storyboard"), requestId: z.string().min(1), nodeId: z.string().min(1),
  params: z.object({ changedOnly: z.boolean().optional(), targets: z.array(z.string().min(1)).min(1),
    model: z.string().optional(), quality: z.string().optional(), aspectRatio: z.string().optional(),
    durationSec: z.number().optional(), generateAudio: z.boolean().optional(), resolution: z.string().optional(),
  }),
})
type Batch = z.infer<typeof storyBatch>
type Binding = { script: string; id: string; kind: "frame" | "video" | "asset" }

// 在受理与采用两个时间点用同一规则计算实际使用的提示词、素材和原选图。
function snapshot(binding: Binding, shots: Shot[], assets: ScriptAsset[], params: Batch["params"]) {
  const { id, kind } = binding
  if (kind === "asset") {
    const asset = assets.find(a => a.id === id)
    if (!asset) throw new Error("资产不存在")
    return { prompt: asset.imagePrompt || asset.description || asset.name, previous: asset.imageUrl ?? null, imageUrls: [] }
  }
  const shot = shots.find(s => s.id === id)
  const video = kind === "video"
  const prompt = (video ? shot?.videoPrompt : shot?.imagePrompt)?.trim()
  if (!shot || !prompt) throw new Error("分镜 " + id + " 缺少提示词")
  const { refs, missing } = resolveLooks(shot, assets, prompt)
  if (missing.length) throw new Error("分镜 " + id + " 缺少造型图 " + missing.join("、"))
  const model = video ? resolveVideoSelection(params.model, params.quality) : undefined
  if (video && !refs.length) throw new Error("分镜 " + id + " 缺少参考图")
  return { prompt: anchorPrompt(prompt, refs, model), previous: (video ? shot.videoUrl : shot.frameUrl) ?? null,
    imageUrls: refUrls(refs), ...(video ? { durationSec: params.durationSec ?? shot.duration ?? 5 } : {}) }
}

// 对比当前镜头与历史成片快照；缺少造型图或提示词时标记为依赖缺失，不阻塞同组其他镜头预览。
export function diffStoryShot(
  binding: Binding,
  shots: Shot[],
  assets: ScriptAsset[],
  params: Batch["params"],
  before: ReturnType<typeof snapshot>,
): { reason: string; missing?: boolean } | null {
  try {
    const current = snapshot(binding, shots, assets, params)
    const reasons: string[] = []
    if (before.prompt !== current.prompt) reasons.push("提示词")
    if (!isDeepStrictEqual(before.imageUrls, current.imageUrls)) reasons.push("参考图")
    if ("durationSec" in current && current.durationSec !== ("durationSec" in before ? before.durationSec : undefined)) {
      reasons.push("时长")
    }
    return reasons.length ? { reason: reasons.join("、") } : null
  } catch (error) {
    return { reason: error instanceof Error ? error.message : "依赖缺失", missing: true }
  }
}

// 只把当前采用的成片与其实际输入对比，手动换图后不沿用旧订单。
export async function storyImpact(projectId: string, groupId: string) {
  const canvas = await prisma.canvas.findUniqueOrThrow({ where: { projectId } })
  const graph = canvas.graph as unknown as Graph
  const script = graph.nodes.find(n => n.id === groupId)?.data.scriptNodeId
  if (typeof script !== "string") throw new Error("缺少分镜组")
  const row = await prisma.storyboard.findUniqueOrThrow({ where: { projectId_nodeId: { projectId, nodeId: script } } })
  const shots = (row.shots ?? []) as Shot[]
  const assets = (row.assets ?? []) as ScriptAsset[]
  const nodes = graph.nodes.filter(n => n.parentId === groupId && n.data.scriptNodeId === script)
  const orders = await prisma.canvasTask.findMany({
    where: { projectId, nodeId: { in: nodes.map(n => n.id) }, status: "completed" },
    orderBy: { createdAt: "desc" }, distinct: ["nodeId"], select: { nodeId: true, input: true, result: true },
  })
  const changes: { id: string; number: number; reason: string; missing?: boolean; params: Batch["params"] }[] = []
  for (const order of orders) {
    const { binding, params, before } = order.input as unknown as {
      binding?: Binding; params: Batch["params"]; before: ReturnType<typeof snapshot>
    }
    const node = nodes.find(n => n.id === order.nodeId)
    if (!binding || binding.script !== script || binding.id !== node?.data.shotId) continue
    const index = shots.findIndex(s => s.id === binding.id)
    if (index < 0) continue
    const shot = shots[index]
    const activeUrl = (binding.kind === "video" ? shot.videoUrl : shot.frameUrl) ?? null
    if (activeUrl !== (order.result as Prisma.JsonObject)?.url) continue
    const diff = diffStoryShot(binding, shots, assets, params, before)
    if (diff) changes.push({ id: order.nodeId, number: index + 1, ...diff, params })
  }
  return changes.sort((a, b) => a.number - b.number)
}

// 整组在同一事务内受理，独立子项并发执行，失败不影响兄弟镜头。
export async function acceptStory(projectId: string, userId: string, batch: Batch) {
  const { requestId, nodeId, params } = batch
  const key = { projectId, userId, requestId }
  const previous = await prisma.canvasTask.findUnique({ where: { projectId_userId_requestId: key } })
  if (previous) {
    if (!isDeepStrictEqual(previous.input, batch)) return null
    return prisma.canvasTask.findUnique({ where: { id: previous.id }, select: taskSummary })
  }
  const canvas = await prisma.canvas.findUniqueOrThrow({ where: { projectId } })
  const graph = canvas.graph as unknown as Graph
  const target = graph.nodes.find(n => n.id === nodeId)
  const script = target?.data.scriptNodeId
  if (typeof script !== "string") throw new Error("缺少脚本节点")
  const row = await prisma.storyboard.findUniqueOrThrow({ where: { projectId_nodeId: { projectId, nodeId: script } } })
  // 按原模型参数重算，确认期间已恢复原状的镜头不再付费。
  const changes = params.changedOnly ? await storyImpact(projectId, nodeId) : null
  const children = batch.params.targets.map((id, index) => {
    const item = changes ? changes.find(c => c.id === id) : null
    if (changes && (!item || item.missing)) throw new Error(item?.missing ? item.reason : "分镜影响范围已变化，请重新预览")
    const params = item ? item.params : batch.params
    const node = graph.nodes.find(n => n.id === id)
    if (!node || node.data.scriptNodeId !== script || (id !== nodeId && node.parentId !== nodeId)) throw new Error("分镜节点已变化")
    const kind = node.data.assetId ? "asset" : node.type === "video" ? "video" : "frame"
    const binding: Binding = { script, kind, id: String(node.data.assetId ?? node.data.shotId) }
    const before = snapshot(binding, (row.shots ?? []) as Shot[], (row.assets ?? []) as ScriptAsset[], params)
    const type = kind === "video" ? "video" : "image"
    const childId = requestId + "-" + index
    const request = taskRequest.parse({ nodeId: id, requestId: childId, type,
      params: { ...params, ...before, mode: "ref", size: params.aspectRatio } })
    return { projectId, userId, nodeId: id, requestId: childId, type,
      input: { binding, before, request, params } as unknown as Prisma.InputJsonObject }
  })
  try {
    const { parent, rows } = await prisma.$transaction(async tx => {
      const parent = await tx.canvasTask.create({ data: { ...key, nodeId, type: "batch", status: "batch", input: batch }, select: taskSummary })
      const rows = await tx.canvasTask.createManyAndReturn({ data: children.map(child => ({ ...child, parentTaskId: parent.id })) })
      return { parent, rows }
    })
    for (const row of rows) void enqueueCanvas({ ...row, parentTaskId: parent.id }).catch(error => console.error("分镜等待补投", error))
    return parent
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      const saved = await prisma.canvasTask.findUnique({ where: { projectId_userId_requestId: key } })
      if (saved && isDeepStrictEqual(saved.input, batch)) return prisma.canvasTask.findUnique({ where: { id: saved.id }, select: taskSummary })
      return null
    }
    throw error
  }
}

// 回写前重读所有实际输入，版本竞争只重放目标镜头。
export async function adoptStory(task: CanvasTask, url: string) {
  const { binding, before, params } = task.input as unknown as { binding: Binding; before: object; params: Batch["params"] }
  const where = { projectId_nodeId: { projectId: task.projectId, nodeId: binding.script } }
  for (let i = 0; i < 3; i++) {
    const row = await prisma.storyboard.findUnique({ where })
    if (!row) return false
    const shots = (row.shots ?? []) as Shot[]
    const assets = (row.assets ?? []) as ScriptAsset[]
    try {
      const current = snapshot(binding, shots, assets, params)
      if (current.previous === url) return true
      if (!isDeepStrictEqual(before, current)) return false
    } catch {
      return false
    }
    const data = binding.kind === "asset"
      ? { assets: assets.map(a => a.id === binding.id ? { ...a, imageUrl: url } : a) }
      : { shots: shots.map(s => s.id === binding.id ? { ...s, [binding.kind === "frame" ? "frameUrl" : "videoUrl"]: url } : s) }
    const updatedAt = new Date(Math.max(Date.now(), row.updatedAt.getTime() + 1))
    const saved = await prisma.storyboard.updateMany({
      where: { id: row.id, updatedAt: row.updatedAt },
      data: { ...data, updatedAt },
    })
    if (saved.count) {
      publishStoryboard(task.projectId, binding.script, updatedAt.toISOString())
      return true
    }
  }
  return false
}
