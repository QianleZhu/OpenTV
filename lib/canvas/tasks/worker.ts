import { isDeepStrictEqual } from "node:util"
import type { CanvasTask, Prisma } from "@prisma/client"
import { prisma } from "@/lib/db"
import { runWithAiCredentials } from "@/lib/ai/credentials"
import { ProviderTaskFailed } from "@/lib/ai/gateway"
import { runWithBilling } from "@/lib/credits/context"
import { resolvePlatformCredentials } from "@/lib/credentials/platform"
import { generateAssetImage, persistToOss } from "@/lib/script/asset-image"
import { generateVideo, persistVideo } from "@/lib/script/video"
import { enqueueCanvas } from "@/lib/workflow/tasks/queue"
import type { Graph } from "../delta"
import { publishTask } from "../events"
import { submitBatch } from "../submit"
import { adoptStory } from "./story"
import { inputs, taskRequest } from "./store"

// 自动恢复按 5s / 15s / 45s 退避，耗尽后进入 dead_letter 等待人工核对恢复。
const BACKOFF_MS = [5000, 15000, 45000]

// 已经有供应商编号时只轮询原单，已拿到临时地址则只补转存。
async function execute(
  task: CanvasTask,
  beforeSubmit: () => Promise<void>,
  record: (providerTaskId: string) => Promise<void>,
  recordTemp: (tempUrl: string) => Promise<void>,
) {
  const request = taskRequest.parse((task.input as Prisma.JsonObject).request)
  const credentials = await resolvePlatformCredentials()
  if (!credentials) throw new Error("平台未配置 AI 凭证")
  const { projectId, userId, id } = task
  return runWithAiCredentials(credentials, () => runWithBilling({ projectId, userId, beforeSubmit, onAccepted: record }, () => {
    const existing = task.providerTaskId ?? undefined
    return request.type === "image"
      ? generateAssetImage(projectId, request.params, record, existing, id, recordTemp)
      : generateVideo(projectId, request.params, record, existing, id, recordTemp)
  }))
}

// 画布只采用输入未变的结果，用户新选的版本优先。
async function adopt(task: CanvasTask, url: string) {
  const { projectId, nodeId, id } = task
  const actor = "task:" + id
  const receipt = await prisma.canvasCommandReceipt.findUnique({
    where: { projectId_commandId: { projectId, commandId: actor } },
  })
  if (receipt?.actorId === actor) return true
  const before = (task.input as Prisma.JsonObject).before
  for (let i = 0; i < 3; i++) {
    const row = await prisma.canvas.findUnique({ where: { projectId } })
    if (!row) return false
    const graph = row.graph as unknown as Graph
    const node = graph.nodes.find(n => n.id === nodeId)
    if (!node || node.type !== task.type || !isDeepStrictEqual(before, inputs(graph, nodeId))) return false
    const data = { ...node.data, url, mediaType: task.type === "image" ? "image/png" : "video/mp4" }
    const saved = await submitBatch(projectId, actor, {
      batchId: actor, baseVersion: row.updatedAt.toISOString(), nodes: { upsert: [{ ...node, data }], remove: [] },
      edges: { upsert: [], remove: [] },
    })
    if (saved.status === 200) return true
  }
  return false
}

// 按轮次领取，旧 Worker 心跳和回调不能覆盖恢复后的状态。
export async function processCanvasTask(id: string, attempt: number) {
  const tasks = prisma.canvasTask
  const [task] = await tasks.updateManyAndReturn({
    where: { id, attempt, status: "queued" }, data: { status: "running", heartbeatAt: new Date(), error: null },
  })
  if (!task) return
  publishTask(task.projectId, task.id, task.nodeId, "running")
  const where = { id, attempt, status: "running" }
  const timer = setInterval(() => {
    void tasks.updateMany({ where, data: { heartbeatAt: new Date() } }).catch(console.error)
  }, 15000)
  let provider = task.providerTaskId
  let submitting = false
  try {
    const savedResult = (task.result as { url?: string; tempUrl?: string } | null) ?? null
    let url = savedResult?.url
    if (!url && savedResult?.tempUrl) {
      // 上次转存失败已保留临时地址，优先只补转存，临时地址失效再回落查原单。
      try {
        url = task.type === "image"
          ? await persistToOss(task.projectId, savedResult.tempUrl, task.id)
          : await persistVideo(task.projectId, savedResult.tempUrl, task.id)
      } catch {
        url = undefined
      }
      if (url) {
        const stored = await tasks.updateMany({ where, data: { result: { url }, stage: "stored" } })
        if (!stored.count) return
      }
    }
    if (!url) {
      url = await execute(task, async () => {
        // 参数与凭证检查通过后才进入受理不明的风险区间。
        const started = await tasks.updateMany({ where, data: { stage: "submitting" } })
        if (!started.count) throw new Error("任务已切换执行轮次")
        submitting = true
      }, async providerTaskId => {
        if (provider === providerTaskId) return
        provider = providerTaskId
        const saved = await tasks.updateMany({ where, data: { providerTaskId, stage: "polling" } })
        if (!saved.count) throw new Error("任务已切换执行轮次")
      }, async tempUrl => {
        const saved = await tasks.updateMany({ where, data: { result: { tempUrl }, stage: "uploading" } })
        if (!saved.count) throw new Error("任务已切换执行轮次")
      })
      const stored = await tasks.updateMany({ where, data: { result: { url }, stage: "stored" } })
      if (!stored.count) return
    }
    const applied = (task.input as Prisma.JsonObject).binding ? await adoptStory(task, url) : await adopt(task, url)
    const finalStatus = applied ? "completed" : "candidate"
    const updated = await tasks.updateMany({ where, data: { status: finalStatus, stage: "done", errorCode: null } })
    if (updated.count) publishTask(task.projectId, task.id, task.nodeId, finalStatus)
  } catch (error) {
    const invalid = !submitting && !provider
    const failed = invalid || error instanceof ProviderTaskFailed
    const retry = Boolean(provider) && !failed && attempt <= BACKOFF_MS.length
    const status = failed ? "failed" : retry ? "retrying" : provider ? "dead_letter" : "uncertain"
    const delayMs = BACKOFF_MS[attempt - 1] ?? BACKOFF_MS[BACKOFF_MS.length - 1]
    const updated = await tasks.updateMany({ where, data: {
      status,
      errorCode: invalid ? "PREPARATION_FAILED" : failed ? "PROVIDER_FAILED" : provider ? "RECONCILE" : "SUBMISSION_UNKNOWN",
      error: error instanceof Error ? error.message : "任务异常",
      nextRetryAt: retry ? new Date(Date.now() + delayMs) : null,
    } })
    if (updated.count) publishTask(task.projectId, task.id, task.nodeId, status)
  } finally {
    clearInterval(timer)
  }
}

// 未知受理结果停在人工核对，禁止无编号自动重新付费。
export async function recoverCanvasTasks() {
  const tasks = prisma.canvasTask
  const expired = { status: "running", heartbeatAt: { lt: new Date(Date.now() - 90000) } }
  await tasks.updateMany({ where: { ...expired, stage: "submitting", providerTaskId: null },
    data: { status: "uncertain", errorCode: "SUBMISSION_UNKNOWN", error: "供应商受理状态待确认" } })
  await tasks.updateMany({
    where: { OR: [{ ...expired, OR: [{ providerTaskId: { not: null } }, { stage: "accepted" }] },
      { status: "retrying", nextRetryAt: { lte: new Date() } }] },
    data: { status: "queued", attempt: { increment: 1 }, nextRetryAt: null },
  })
  const rows = await tasks.findMany({ where: { status: "queued" }, select: { id: true, type: true, attempt: true, parentTaskId: true } })
  for (const task of rows) await enqueueCanvas(task)
}
