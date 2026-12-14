// 作业重启后继续轮询原请求，避免再次向供应商提交付费素材。
import { AsyncLocalStorage } from "node:async_hooks"
import type { WorkflowTask } from "@prisma/client"
import { prisma } from "@/lib/db"

export const currentTask = new AsyncLocalStorage<WorkflowTask>()

// 供应商受理后立即记录请求编号。
export async function providerRequest(create: () => Promise<string>) {
  const task = currentTask.getStore()
  if (!task) return create()
  if (task.providerTaskId) return task.providerTaskId
  const providerTaskId = await create()
  await prisma.workflowTask.update({ where: { id: task.id }, data: { providerTaskId } })
  task.providerTaskId = providerTaskId
  return providerTaskId
}
