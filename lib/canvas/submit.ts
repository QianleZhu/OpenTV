// 画布命令与回执原子提交，重试时区分原提交版本和当前图版本。
import { Prisma } from "@prisma/client"
import { publishCanvas } from "./events"
import { prisma } from "@/lib/db"
import { mergeGraph, type Batch, type Graph } from "./delta"

// 版本落后时返回最新图，浏览器据此重放尚未确认的操作。
export async function submitBatch(projectId: string, actorId: string, batch: Batch, result?: Prisma.InputJsonObject) {
  const { batchId: commandId, baseVersion } = batch
  const key = { projectId, commandId }
  for (let attempt = 0; attempt < 3; attempt++) {
    const row = await prisma.canvas.findUnique({ where: { projectId } })
    const version = row?.updatedAt.toISOString() ?? null
    const receipt = await prisma.canvasCommandReceipt.findUnique({ where: { projectId_commandId: key } })
    if (receipt && receipt.actorId !== actorId) return { status: 409, body: { error: "批次编号已占用" } }
    if (receipt || row?.lastBatchId === commandId) {
      const committed = receipt?.version.toISOString() ?? version
      // 两次查询之间若刚刚提交，以回执为准，不返回更早的图。
      const latest = version && committed && version > committed ? { graph: row?.graph, latestVersion: version } : {}
      return { status: 200, body: { batchId: commandId, version: committed, result: receipt?.result, ...latest } }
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
          const result = await tx.canvas.updateMany({ where: { projectId, updatedAt: row.updatedAt }, data })
          if (!result.count) return false
        } else {
          await tx.canvas.create({ data: { projectId, ...data } })
        }
        await tx.canvasCommandReceipt.create({ data: { ...key, actorId, result, version: updatedAt } })
        return true
      })
      if (saved) {
        const version = updatedAt.toISOString()
        publishCanvas(projectId, version, batch, actorId)
        return { status: 200, body: { version, batchId: commandId } }
      }
    } catch (error) {
      // 并发首次创建或原请求刚完成，重新读取回执。
      if (!(error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002")) throw error
    }
  }
  return { status: 409, body: { error: "画布持续更新，请重新读取" } }
}
