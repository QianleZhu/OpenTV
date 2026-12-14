// 每种媒体独立排队，数据库记录在 BullMQ 清理作业后仍可查询。
import { Queue, Worker } from "bullmq"
import type { Prisma, WorkflowTask } from "@prisma/client"
import { prisma } from "@/lib/db"

export const tasks = prisma.workflowTask
export type Scope = Pick<WorkflowTask, "projectId" | "episodeId" | "userId">
const limits = { production: 2, image: 3, audio: 4, video: 2 }
export type Lane = keyof typeof limits
const queues = new Map<string, Queue>()
const options = {
  prefix: (process.env.REDIS_PREFIX || "opentv:" + (process.env.NODE_ENV || "development")) + ":tasks",
  connection: { url: process.env.REDIS_URL || "redis://localhost:6379" },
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
  await queue.add(lane, { id: task.id, attempt: task.attempt }, {
    jobId, removeOnComplete: 100, removeOnFail: 100, priority: task.parentTaskId ? 2 : 1,
  })
}

// 同一工具调用只受理一次，重放历史消息不会重复扣费。
export async function submit(scope: Scope, type: Lane, input: Prisma.InputJsonObject, toolCallId = crypto.randomUUID() as string, targetId?: string, parentTaskId?: string) {
  const data = { ...scope, type, input, toolCallId, targetId, parentTaskId }
  const task = await tasks.upsert({
    where: { episodeId_toolCallId: { episodeId: scope.episodeId, toolCallId } },
    create: data, update: {},
  })
  if (task.status === "queued") await enqueue(task)
  return { taskId: task.id, status: task.status }
}

// 只在状态仍匹配时接受控制指令。
export async function control(scope: Scope, id: string, action: string) {
  const task = await tasks.findFirst({ where: { ...scope, id } })
  if (!task) return null
  const where = { id, status: task.status, attempt: task.attempt }
  if (action === "cancel" && ["queued", "waiting", "running"].includes(task.status)) {
    const running = task.status === "running"
    await tasks.updateMany({ where, data: { status: running ? "cancelling" : "cancelled", completedAt: running ? null : new Date() } })
  } else if ((action === "retry" && task.status === "failed") || (action === "resume" && task.status === "waiting")) {
    const next = await tasks.updateManyAndReturn({ where, data: { status: "queued", attempt: { increment: 1 }, error: null, completedAt: null } })
    if (next[0]) await enqueue(next[0])
  } else return null
  return tasks.findUnique({ where: { id } })
}

// 工作进程只接收任务标识，完成事务之后才向 BullMQ 返回真实产物。
export async function startWorkers(processTask: (task: WorkflowTask) => Promise<Prisma.InputJsonValue>, recoveryScope?: Scope) {
  const workers = Object.entries(limits).map(([lane, concurrency]) => new Worker(lane, async job => {
    const { id, attempt } = job.data as { id: string; attempt: number }
    const key = { id, attempt }
    const [task] = await tasks.updateManyAndReturn({
      where: { ...key, status: "queued" }, data: { status: "running", startedAt: new Date() },
    })
    if (!task) {
      // 已领取但失去执行进程的付费任务需显式重试。
      await tasks.updateMany({ where: { ...key, status: "running" }, data: { status: "failed", error: "执行中断，请核对后重试" } })
      await finishCancellation(key)
      return
    }
    try {
      const result = await processTask(task)
      const saved = await tasks.updateMany({ where: { ...key, status: "running" }, data: { status: "completed", result, completedAt: new Date() } })
      if (saved.count) return result
    } catch (error) {
      await tasks.updateMany({ where: { ...key, status: "running" }, data: { status: "failed", error: error instanceof Error ? error.message : "任务失败", completedAt: new Date() } })
      throw error
    } finally {
      await finishCancellation(key)
    }
  }, { ...options, concurrency }))
  for (const worker of workers) worker.on("error", console.error)
  // 补投写库后尚未送达 Redis 的作业，相同 jobId 在队列中去重。
  for (const task of await tasks.findMany({ where: { ...recoveryScope, status: "queued" } })) await enqueue(task)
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
