import { Prisma } from "@prisma/client"
import { isDeepStrictEqual } from "node:util"
import { z } from "zod"
import { prisma } from "@/lib/db"
import { enqueueCanvas } from "@/lib/workflow/tasks/queue"
import type { Graph } from "../delta"
import { publishTask } from "../events"

// 受理时固定实际请求和上游输入，重放不因画布后续变化而改变原单。
const params = z.object({
  prompt: z.string().trim().min(1), model: z.string().optional(),
  imageUrls: z.array(z.httpUrl()).max(30).optional(),
})
export const taskRequest = z.discriminatedUnion("type", [
  z.object({ type: z.literal("image"), nodeId: z.string().min(1), requestId: z.string().min(1),
    params: params.extend({ size: z.string().optional(), resolution: z.string().optional() }) }),
  z.object({ type: z.literal("video"), nodeId: z.string().min(1), requestId: z.string().min(1),
    params: params.extend({ mode: z.enum(["ref", "t2v"]), videoUrls: z.array(z.httpUrl()).max(10).optional(),
      audioUrls: z.array(z.httpUrl()).max(10).optional(), durationSec: z.number().optional(),
      aspectRatio: z.string().optional(), quality: z.string().optional(), generateAudio: z.boolean().optional() }) }),
])

export type TaskRequest = z.infer<typeof taskRequest>

// 标题和坐标不改变本次生成；选图、正文、模型或上游变化则只保留候选。
export function inputs(graph: Graph, nodeId: string) {
  const node = graph.nodes.find(n => n.id === nodeId)
  if (!node) return null
  const data = { ...node.data }
  delete data.title
  const refs = graph.edges.filter(e => e.target === nodeId).map(e => ({
    id: e.source, data: graph.nodes.find(n => n.id === e.source)?.data ?? null,
  }))
  return { data, refs }
}

export const taskSummary = {
  id: true, requestId: true, nodeId: true, type: true, status: true, stage: true, result: true,
  providerTaskId: true, error: true, errorCode: true, createdAt: true, updatedAt: true,
}

// 同一请求先查回执，唯一索引同时限制并发双击。
export async function acceptTask(projectId: string, userId: string, request: TaskRequest) {
  const { nodeId, type, requestId } = request
  const key = { projectId, userId, requestId }
  const where = { projectId_userId_requestId: key }
  const previous = await prisma.canvasTask.findUnique({ where })
  if (!previous) {
    const row = await prisma.canvas.findUnique({ where: { projectId } })
    const graph = row?.graph as unknown as Graph | undefined
    const node = graph?.nodes.find(n => n.id === nodeId)
    if (!graph || !node || node.type !== type || node.data.scriptNodeId) return null
    try {
      const input = { request, before: inputs(graph, nodeId) } as unknown as Prisma.InputJsonObject
      const task = await prisma.canvasTask.create({ data: { ...key, nodeId, type, input }, select: taskSummary })
      // 数据库提交即受理，Redis 暂时不可用时由 Worker 定期补投。
      void enqueueCanvas({ ...task, attempt: 1, parentTaskId: null }).catch(error => console.error("等待补投", error))
      publishTask(projectId, task.id, nodeId, task.status)
      return task
    } catch (error) {
      if (!(error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002")) throw error
    }
  }
  const saved = previous ?? await prisma.canvasTask.findUnique({ where })
  if (!saved || !isDeepStrictEqual((saved.input as Prisma.JsonObject).request, request)) return null
  return prisma.canvasTask.findUnique({ where, select: taskSummary })
}

// 队列取消与 Worker 领取互斥；运行中取消停止自动应用；恢复支持 uncertain 和 dead_letter 的已有订单。
export async function controlTask(projectId: string, userId: string, id: string, action: "cancel" | "resume" | "release") {
  const resume = action === "resume"
  const cancel = action === "cancel"
  const [task] = await prisma.canvasTask.updateManyAndReturn({
    where: {
      id, projectId, userId,
      ...(cancel
        ? { status: { in: ["queued", "running", "retrying"] } }
        : resume
          ? { status: { in: ["uncertain", "dead_letter"] }, providerTaskId: { not: null } }
          : { status: "uncertain", providerTaskId: null }),
    },
    data: { status: resume ? "queued" : "cancelled", attempt: { increment: 1 }, error: null, errorCode: null },
    select: { id: true, nodeId: true, type: true, attempt: true, parentTaskId: true },
  })
  if (task && resume) void enqueueCanvas(task).catch(error => console.error("等待补投", error))
  if (task) publishTask(projectId, task.id, task.nodeId, resume ? "queued" : "cancelled")
  return !!task
}
