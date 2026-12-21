// 事件只携带变更索引，画布内容始终按项目权限读取。
import { redis } from "@/lib/redis"
import type { Batch } from "./delta"

// 环境隔离沿用应用的 Redis 前缀。
export function canvasChannel(projectId: string) {
  return (process.env.REDIS_PREFIX || "opentv:" + process.env.NODE_ENV) + ":canvas:" + projectId
}

// 事务提交后发送，通知失败不改变写入结果。
export function publishCanvas(projectId: string, version: string, batch: Batch, actorId: string) {
  const event = {
    projectId, domain: "canvas", version, commandId: batch.batchId,
    source: actorId.startsWith("token:") ? "external" : "browser",
    nodes: [...batch.nodes.remove, ...batch.nodes.upsert.map(n => n.id)],
    edges: [...batch.edges.remove, ...batch.edges.upsert.map(e => e.id)],
  }
  void redis.publish(canvasChannel(projectId), JSON.stringify(event)).catch(error => console.error("画布通知失败", error))
}
