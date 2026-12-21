// 每种媒体独立排队，数据库记录在 BullMQ 清理作业后仍可查询。
import { Queue, Worker } from "bullmq"
import type { Prisma, WorkflowTask } from "@prisma/client"
import { prisma } from "@/lib/db"

export const tasks = prisma.workflowTask
export type Scope = Pick<WorkflowTask, "projectId" | "episodeId" | "userId">
const limits = { production: 2, image: 3, audio: 4, video: 2, review: 1 }
export type Lane = keyof typeof limits
const queues = new Map<string, Queue>()
const options = {
  prefix: (process.env.REDIS_PREFIX || "opentv:" + (process.env.NODE_ENV || "development")) + ":tasks",
  connection: { url: process.env.REDIS_URL || "redis://localhost:6379" },
}

// 两种业务共享媒体并发预算，交互单次生成优先于批量子任务。
export async function enqueueCanvas(task: { id: string; attempt: number; type: string; parentTaskId?: string | null }) {
  const lane = task.type
  if (lane !== "image" && lane !== "video") throw new Error("不支持该画布任务")
  let queue = queues.get(lane)
  if (!queue) {
    queue = new Queue(lane, options)
    queues.set(lane, queue)
  }
  await queue.add(lane, { source: "canvas", id: task.id, attempt: task.attempt }, {
    jobId: `canvas-${task.id}-${task.attempt}`, removeOnComplete: 100, removeOnFail: 100,
    priority: task.parentTaskId ? 2 : 1,
  })
}

// 每次重试使用新的版本，避免旧任务的晚到结果覆盖新任务。
async function enqueue(task: WorkflowTask) {
  const lane = task.type as Lane
  let queue = queues.get(lane)
  if (!queue) {
    queue = new Queue(lane, options)
    queues.set(lane, queue)
  }
  const jobId = task.id + "-" + task.attempt
  try {
    await queue.add(lane, { id: task.id, attempt: task.attempt }, {
      jobId, removeOnComplete: 100, removeOnFail: 100, priority: task.parentTaskId ? 2 : 1,
    })
  } catch (error) {
    await tasks.updateMany({
      where: { id: task.id, status: "queued", attempt: task.attempt },
      data: { status: "failed", error: "任务入队失败，请重试", completedAt: new Date() },
    })
    throw error
  }
}

// 同一工具调用只受理一次，重放历史消息不会重复扣费。
export async function submit(scope: Scope, type: Lane, input: Prisma.InputJsonObject, toolCallId = crypto.randomUUID() as string, targetId?: string, parentTaskId?: string) {
  const data = { ...scope, type, input, toolCallId, targetId, parentTaskId }
  const task = await tasks.upsert({
    where: { episodeId_toolCallId: { episodeId: scope.episodeId, toolCallId } },
    create: data, update: {},
  })
  if (task.userId !== scope.userId) throw new Error("任务编号已被使用")
  if (task.status === "queued") await enqueue(task)
  return { taskId: task.id, status: task.status }
}

// 只在状态仍匹配时接受控制指令。
export async function control(scope: Scope, id: string, action: string, internal = false) {
  if (!id) return null
  const task = await tasks.findFirst({ where: { ...scope, id } })
  if (!task) return null
  if (!internal && action === "resume" && (task.progress as { children?: string[] })?.children?.length) return null
  const where = { id, status: task.status, attempt: task.attempt }
  if (action === "cancel" && task.type === "production") {
    await tasks.updateMany({ where: { parentTaskId: id, status: "queued" }, data: { status: "cancelled", completedAt: new Date() } })
  }
  if (action === "cancel" && ["queued", "waiting", "running"].includes(task.status)) {
    const running = task.status === "running"
    await tasks.updateMany({ where, data: { status: running ? "cancelling" : "cancelled", completedAt: running ? null : new Date() } })
  } else if ((action === "retry" && task.status === "failed") || (action === "resume" && task.status === "waiting")) {
    const next = await tasks.updateManyAndReturn({ where, data: { status: "queued", providerTaskId: null, attempt: { increment: 1 }, error: action === "retry" && task.type === "production" ? task.error : null, completedAt: null } })
    if (next[0]) await enqueue(next[0])
  } else return null
  return tasks.findUnique({ where: { id } })
}

// 工作进程只接收任务标识，完成事务之后才向 BullMQ 返回真实产物。
export async function startWorkers(processTask: (task: WorkflowTask) => Promise<Prisma.InputJsonValue>, recoveryScope?: Scope) {
  const workers = Object.entries(limits).map(([lane, concurrency]) => new Worker(lane, async job => {
    const { id, attempt } = job.data as { id: string; attempt: number }
    const key = { id, attempt }
    if (job.data.source === "canvas") {
      const { processCanvasTask } = await import("@/lib/canvas/tasks/worker")
      return processCanvasTask(id, attempt)
    }
    const [task] = await tasks.updateManyAndReturn({
      where: { ...key, OR: [{ status: "queued" }, { status: "running", providerTaskId: { not: null } }] }, data: { status: "running", startedAt: new Date() },
    })
    if (!task) {
      // 已领取但失去执行进程的付费任务需显式重试。
      await tasks.updateMany({ where: { ...key, status: "running" }, data: { status: "failed", error: "执行中断，请核对后重试" } })
      await finishCancellation(key)
      return
    }
    try {
      if (task.parentTaskId && !await tasks.count({ where: { id: task.parentTaskId, status: { in: ["running","waiting"] } } })) {
        await tasks.update({ where: { id }, data: { status: "cancelled", completedAt: new Date() } })
        return
      }
      const result = await processTask(task)
      const saved = await tasks.updateMany({ where: { ...key, status: "running" }, data: { status: "completed", error: null, result, completedAt: new Date() } })
      if (saved.count) return result
    } catch (error) {
      await tasks.updateMany({ where: { ...key, status: "running" }, data: { status: "failed", error: error instanceof Error ? error.message : "任务失败", completedAt: new Date() } })
      throw error
    } finally {
      await finishCancellation(key)
      if (task.parentTaskId) await wakeParent(task.parentTaskId)
      else {
        // 引用已有图片任务时无需改变其原有父子关系。
        const dependents = await tasks.findMany({ where: {
          episodeId: task.episodeId, status: "waiting", type: { in: ["video", "review"] },
          progress: { path: ["children"], array_contains: [id] },
        } })
        for (const dependent of dependents) await wakeParent(dependent.id)
      }
    }
  }, { ...options, concurrency }))
  for (const worker of workers) worker.on("error", console.error)
  // 补投写库后尚未送达 Redis 的作业，相同 jobId 在队列中去重。
  for (const task of await tasks.findMany({ where: { ...recoveryScope, status: "queued" } })) await enqueue(task)
  for (const task of await tasks.findMany({ where: { ...recoveryScope, status: "waiting" } })) await wakeParent(task.id)
  return workers
}

// 外部请求无法撤销时仍丢弃取消后的返回值。
async function finishCancellation(key: { id: string; attempt: number }) {
  await tasks.updateMany({ where: { ...key, status: "cancelling" }, data: { status: "cancelled", completedAt: new Date() } })
}

// 进程退出时关闭生产端连接。
export async function closeQueues() {
  await Promise.all([...queues.values()].map(queue => queue.close()))
  queues.clear()
}

// 同一集按当前等待点恢复，定妆反馈允许回到角色阶段。
export async function scheduleProduction(scope: Scope, input: Prisma.InputJsonObject, callId?: string) {
  const current = await tasks.findFirst({ where: { episodeId: scope.episodeId, type: "production", status: { in: ["queued", "running", "waiting", "cancelling"] } } })
  if (current) {
    if (current.toolCallId === callId) return { taskId: current.id, status: current.status }
    if (current.status !== "waiting" || current.userId !== scope.userId) return { error: "本集正在制作" }
    if (input.phase !== (current.progress as { next?: string })?.next && !(input.phase === "characters" && input.feedback)) return { error: "请先确认当前阶段或取消旧任务" }
    await tasks.update({ where: { id: current.id }, data: { input: { ...current.input as Prisma.InputJsonObject, feedback: input.feedback ?? "" } } })
    const task = await control(scope, current.id, "resume")
    return task ? { taskId: task.id, status: task.status } : { error: "任务状态已改变" }
  }
  if (input.phase === "script" && !input.topic) return { error: "缺少制作主题" }
  return submit(scope, "production", { targetSeconds: 60, ...input }, callId)
}

// 仅最后一个结束的子任务触发调度，状态与轮次条件避免重复恢复。
export async function wakeParent(id: string) {
  const parent = await tasks.findUnique({ where: { id } })
  if (!parent || parent.status !== "waiting") return
  const progress = parent.progress as { children?: string[]; phase?: string }
  const ids = progress?.children
  if (!ids?.length) return
  const children = await tasks.findMany({ where: { id: { in: ids } }, select: { id: true, status: true } })
  const finished = children.filter(child => ["failed","cancelled","completed"].includes(child.status))
  if (finished.length !== ids.length) {
    await tasks.updateMany({ where: { id, status: "waiting", attempt: parent.attempt }, data: { progress: { ...progress, finished: finished.length } } })
    return
  }
  await control({ projectId: parent.projectId, episodeId: parent.episodeId, userId: parent.userId }, id, "resume", true)
}

// 先持久化依赖，再检查已完成的上游，支持引用历史候选或正在生成的图片。
export async function followImages(scope: Scope, ids: string[], type: "video" | "review", prompt: string, toolCallId: string) {
  const sources = await tasks.findMany({ where: { ...scope, id: { in: ids }, type: "image", parentTaskId: null } })
  if (!ids.length || sources.length !== ids.length) return { error: "请选择当前集的图片任务" }
  const task = await tasks.upsert({
    where: { episodeId_toolCallId: { episodeId: scope.episodeId, toolCallId } },
    create: { ...scope, type, toolCallId, status: "waiting", progress: { children: ids }, input: { ids, prompt } },
    update: {},
  })
  if (task.userId !== scope.userId) throw new Error("任务编号已被使用")
  await wakeParent(task.id)
  return { taskId: task.id, status: (await tasks.findUniqueOrThrow({ where: { id: task.id } })).status }
}
