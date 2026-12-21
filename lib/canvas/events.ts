// 事件只携带变更索引，画布内容始终按项目权限读取。
import { redis } from "@/lib/redis"
import type { Batch } from "./delta"

// 环境隔离沿用应用的 Redis 前缀。
export function canvasChannel(projectId: string) {
  return (process.env.REDIS_PREFIX || "opentv:" + process.env.NODE_ENV) + ":canvas:" + projectId
}

function publish(projectId: string, event: Record<string, unknown>) {
  void redis.publish(canvasChannel(projectId), JSON.stringify(event)).catch(error => console.error("画布通知失败", error))
}

// 事务提交后发送，通知失败不改变写入结果。
export function publishCanvas(projectId: string, version: string, batch: Batch, actorId: string) {
  publish(projectId, {
    projectId, domain: "canvas", version, commandId: batch.batchId,
    source: actorId.startsWith("token:") ? "external" : actorId.startsWith("agent:") ? "agent" : actorId.startsWith("task:") ? "task" : "browser",
    nodes: [...batch.nodes.remove, ...batch.nodes.upsert.map(n => n.id)],
    edges: [...batch.edges.remove, ...batch.edges.upsert.map(e => e.id)],
  })
}

// 分镜与资产更新通知：Canvas.graph 版本可能不变，前端据此独立刷新分镜缓存。
export function publishStoryboard(projectId: string, scriptNodeId: string, version: string) {
  publish(projectId, { projectId, domain: "storyboard", scriptNodeId, version })
}

// 媒体任务状态变化通知：前端订阅后可即时更新进度与候选结果。
export function publishTask(projectId: string, taskId: string, nodeId: string, status: string) {
  publish(projectId, { projectId, domain: "task", taskId, nodeId, status })
}
