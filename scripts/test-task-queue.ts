// 使用本地独立队列验证任务回查，不调用供应商。
import assert from "node:assert/strict"
import { setTimeout as delay } from "node:timers/promises"
import { prisma } from "../lib/db"
import { startWorkers, submit, tasks, control, closeQueues } from "../lib/workflow/tasks/queue"

// 仅清理本次运行所属的模拟任务。
async function testQueue() {
  const episode = await prisma.episode.findFirstOrThrow()
  const scope = { userId: crypto.randomUUID(), projectId: episode.projectId, episodeId: episode.id }
  const cancel = await submit(scope, "image", {})
  await control(scope, cancel.taskId, "cancel")
  const workers = await startWorkers(async task => {
    if (task.type === "audio") throw new Error("模拟失败")
    return { url: "mock.png" }
  }, scope)
  try {
    const ok = await submit(scope, "image", {}, "same")
    assert.equal((await submit(scope, "image", {}, "same")).taskId, ok.taskId)
    const failed = await submit(scope, "audio", {})
    for (let n = 0; n < 100 && await tasks.count({ where: { ...scope, completedAt: null } }); n++) await delay(100)
    const read = (id: string) => tasks.findFirstOrThrow({ where: { ...scope, id } })
    assert.deepEqual((await read(ok.taskId)).result, { url: "mock.png" })
    assert.equal((await read(cancel.taskId)).status, "cancelled")
    assert.equal((await read(failed.taskId)).status, "failed")
    console.log("队列成功、去重、失败和取消通过")
  } finally {
    await Promise.all(workers.map(worker => worker.close()))
    await closeQueues()
    await tasks.deleteMany({ where: scope })
  }
}

testQueue().catch(error => { console.error(error); process.exit(1) })
