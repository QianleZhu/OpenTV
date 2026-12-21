// 画布命令与回执原子提交，同项目共享进程内短写队列，跨进程由数据库版本条件兜底。
import { Prisma } from "@prisma/client"
import { publishCanvas } from "./events"
import { prisma } from "@/lib/db"
import { mergeGraph, type Batch, type Graph } from "./delta"

// 同一项目的写入在进程内串行排队，不同项目互不阻塞；单项抛错不影响后续提交。
const projectQueues = new Map<string, Promise<unknown>>()
let lastReceiptSweep = 0
const RECEIPT_TTL_MS = 7 * 24 * 60 * 60 * 1000
const RECEIPT_SWEEP_INTERVAL_MS = 10 * 60 * 1000

export function enqueueProjectWrite<T>(projectId: string, task: () => Promise<T>): Promise<T> {
  const prev = projectQueues.get(projectId) ?? Promise.resolve()
  const run = prev.catch(() => undefined).then(task)
  const settled = run.catch(() => undefined).finally(() => {
    if (projectQueues.get(projectId) === settled) projectQueues.delete(projectId)
  })
  projectQueues.set(projectId, settled)
  return run
}

function sweepExpiredReceipts() {
  const now = Date.now()
  if (now - lastReceiptSweep < RECEIPT_SWEEP_INTERVAL_MS) return
  lastReceiptSweep = now
  const cutoff = new Date(now - RECEIPT_TTL_MS)
  void prisma.canvasCommandReceipt.deleteMany({ where: { createdAt: { lt: cutoff } } }).catch(() => {})
}

// 版本落后时返回最新图，浏览器据此重放尚未确认的操作。
export function submitBatch(projectId: string, actorId: string, batch: Batch, result?: Prisma.InputJsonObject) {
  return enqueueProjectWrite(projectId, async () => {
    const { batchId: commandId, baseVersion } = batch
    const key = { projectId, commandId }
    for (let attempt = 0; attempt < 3; attempt++) {
      const row = await prisma.canvas.findUnique({ where: { projectId } })
      const version = row?.updatedAt.toISOString() ?? null
      const receipt = await prisma.canvasCommandReceipt.findUnique({ where: { projectId_commandId: key } })
      if (receipt && receipt.actorId !== actorId) return { status: 409, body: { error: "批次编号已占用" } }
      if (receipt) {
        const committed = receipt.version.toISOString()
        // 两次查询之间若刚刚提交，以回执为准，不返回更早的图。
        const latest = version && committed && version > committed ? { graph: row?.graph, latestVersion: version } : {}
        return { status: 200, body: { batchId: commandId, version: committed, result: receipt.result, ...latest } }
      }
      if (version !== baseVersion) {
        return { status: 409, body: { error: "画布已更新", version, graph: row?.graph } }
      }
      let graph: Prisma.InputJsonValue
      try {
        graph = mergeGraph((row?.graph ?? { nodes: [], edges: [] }) as unknown as Graph, batch) as unknown as Prisma.InputJsonValue
      } catch {
        return { status: 400, body: { error: "画布顺序或连线不合法" } }
      }
      const updatedAt = new Date(Math.max(Date.now(), (row?.updatedAt.getTime() ?? 0) + 1))
      try {
        const saved = await prisma.$transaction(async tx => {
          const data = { graph, updatedAt, lastBatchId: commandId }
          if (row) {
            const updated = await tx.canvas.updateMany({ where: { projectId, updatedAt: row.updatedAt }, data })
            if (!updated.count) return false
          } else {
            await tx.canvas.create({ data: { projectId, ...data } })
          }
          await tx.canvasCommandReceipt.create({ data: { ...key, actorId, result, version: updatedAt } })
          return true
        })
        if (saved) {
          const nextVersion = updatedAt.toISOString()
          publishCanvas(projectId, nextVersion, batch, actorId)
          sweepExpiredReceipts()
          return { status: 200, body: { version: nextVersion, batchId: commandId } }
        }
      } catch (error) {
        // 并发首次创建或原请求刚完成，重新读取回执。
        if (!(error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002")) throw error
      }
    }
    return { status: 409, body: { error: "画布持续更新，请重新读取" } }
  })
}
