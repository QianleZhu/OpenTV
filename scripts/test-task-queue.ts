// 使用本地独立队列验证任务回查，不调用供应商。
import { execFile } from "node:child_process"
import { promisify } from "node:util"
import assert from "node:assert/strict"
import { setTimeout as delay } from "node:timers/promises"
import { prisma } from "../lib/db"
import { followImages, startWorkers, submit, tasks, control, closeQueues } from "../lib/workflow/tasks/queue"

// 仅清理本次运行所属的模拟任务。
async function testQueue() {
  const episode = await prisma.episode.findFirstOrThrow()
  const scope = { userId: crypto.randomUUID(), projectId: episode.projectId, episodeId: episode.id }
  const cancel = await submit(scope, "image", {})
  await control(scope, cancel.taskId, "cancel")
  let reviews = 0
  const workers = await startWorkers(async task => {
    if (task.type === "audio") throw new Error("模拟失败")
    if (task.type === "review") reviews++
    return { candidates: [{ kind: "image", url: "mock.png" }] }
  }, scope)
  try {
    // 独立提交进程模拟 Web 端，消费者不共享内存。
    const { stdout } = await promisify(execFile)(process.execPath, ["--import", "tsx", "-e",
      "const q=require('./lib/workflow/tasks/queue.ts'); q.submit(JSON.parse(process.argv[1]),'image',{},'same').then(async result=>{console.log(JSON.stringify(result)); await q.closeQueues()})",
      JSON.stringify(scope)])
    const ok = JSON.parse(stdout)
    assert.equal((await submit(scope, "image", {}, "same")).taskId, ok.taskId)
    const second = await submit(scope, "image", {})
    const third = await submit(scope, "image", {})
    const ids = [ok.taskId, second.taskId, third.taskId]
    await followImages(scope, ids, "review", "评审", "review")
    await followImages(scope, ids, "review", "评审", "review")
    const failed = await submit(scope, "audio", {})
    for (let n = 0; n < 100 && await tasks.count({ where: { ...scope, completedAt: null } }); n++) await delay(100)
    const read = (id: string) => tasks.findFirstOrThrow({ where: { ...scope, id } })
    assert.deepEqual((await read(ok.taskId)).result, { candidates: [{ kind: "image", url: "mock.png" }] })
    assert.equal(reviews, 1)
    assert.equal((await read(cancel.taskId)).status, "cancelled")
    assert.equal((await read(failed.taskId)).status, "failed")
    console.log("队列成功、去重、失败、取消和单次汇总通过")
  } finally {
    await Promise.all(workers.map(worker => worker.close()))
    await closeQueues()
    await tasks.deleteMany({ where: scope })
  }
}

testQueue().catch(error => { console.error(error); process.exit(1) })
