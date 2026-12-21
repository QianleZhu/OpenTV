import { isDeepStrictEqual } from "node:util"
import type { CanvasTask, Prisma } from "@prisma/client"
import { prisma } from "@/lib/db"
import { runWithAiCredentials } from "@/lib/ai/credentials"
import { ProviderTaskFailed } from "@/lib/ai/gateway"
import { runWithBilling } from "@/lib/credits/context"
import { resolvePlatformCredentials } from "@/lib/credentials/platform"
import { generateAssetImage } from "@/lib/script/asset-image"
import { generateVideo } from "@/lib/script/video"
import { enqueueCanvas } from "@/lib/workflow/tasks/queue"
import type { Graph } from "../delta"
import { submitBatch } from "../submit"
import { adoptStory } from "./story"
import { inputs, taskRequest } from "./store"

// 已经有供应商编号时只轮询原单，已转存则直接继续回写。
async function execute(task: CanvasTask, beforeSubmit: () => Promise<void>, record: (providerTaskId: string) => Promise<void>) {
  const request = taskRequest.parse((task.input as Prisma.JsonObject).request)
  const credentials = await resolvePlatformCredentials()
  if (!credentials) throw new Error("平台未配置 AI 凭证")
  const { projectId, userId, id } = task
  return runWithAiCredentials(credentials, () => runWithBilling({ projectId, userId, beforeSubmit, onAccepted: record }, () => {
    const existing = task.providerTaskId ?? undefined
    return request.type === "image"
      ? generateAssetImage(projectId, request.params, record, existing, id)
      : generateVideo(projectId, request.params, record, existing, id)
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
  const where = { id, attempt, status: "running" }
  const timer = setInterval(() => {
    void tasks.updateMany({ where, data: { heartbeatAt: new Date() } }).catch(console.error)
  }, 15000)
  let provider = task.providerTaskId
  let submitting = false
  try {
    let url = (task.result as { url?: string } | null)?.url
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
      })
      const stored = await tasks.updateMany({ where, data: { result: { url }, stage: "stored" } })
      if (!stored.count) return
    }
    const applied = (task.input as Prisma.JsonObject).binding ? await adoptStory(task, url) : await adopt(task, url)
    await tasks.updateMany({ where, data: { status: applied ? "completed" : "candidate", stage: "done", errorCode: null } })
  } catch (error) {
    const invalid = !submitting && !provider
    const failed = invalid || error instanceof ProviderTaskFailed
    const retry = provider && !failed && attempt < 4
    const status = failed ? "failed" : retry ? "retrying" : "uncertain"
    await tasks.updateMany({ where, data: {
      status, errorCode: invalid ? "PREPARATION_FAILED" : failed ? "PROVIDER_FAILED" : provider ? "RECONCILE" : "SUBMISSION_UNKNOWN",
      error: error instanceof Error ? error.message : "任务异常",
      nextRetryAt: retry ? new Date(Date.now() + 15000 * attempt) : null,
    } })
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
  const rows = await tasks.findMany({ where: { status: "queued" }, select: { id: true, type: true, attempt: true } })
  for (const task of rows) await enqueueCanvas(task)
}
