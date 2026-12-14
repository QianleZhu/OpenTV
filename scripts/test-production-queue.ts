// 真实 PostgreSQL 检查点与 Redis，供应商替换为本地模拟，不触碰已有剧集内容。
import { strict as assert } from "node:assert"
import { setTimeout as delay } from "node:timers/promises"
import { prisma } from "../lib/db"
import { createEpisode, getEpisode, saveEpisodeDoc } from "../lib/workflow/store"
import { sceneSchema } from "../lib/video-dsl/schema"
import { closeQueues, control, startWorkers, submit, tasks } from "../lib/workflow/tasks/queue"
import { produce } from "../lib/workflow/tasks/production"

// 在测试集触发一次部分失败，验证只补失败的台词。
async function test() {
  const { projectId } = await prisma.workflow.findFirstOrThrow()
  const episode = await createEpisode(projectId, "队列验证")
  const scope = { projectId, episodeId: episode.id, userId: crypto.randomUUID() }
  episode.doc.scenes = [sceneSchema.parse({ id: "s1", kind: "story", lines: [{ id: "a", text: "甲" }, { id: "b", text: "乙" }] })]
  await saveEpisodeDoc(projectId, episode.id, episode.doc, episode.updatedAt)
  let executed = 0
  const workers = await startWorkers(async task => {
    if (task.type === "production") return produce(task)
    executed++
    if (task.targetId === "a" && !task.attempt) throw new Error("模拟缺失")
    return { candidates: [{ sourceFrames: 60, url: "https://example.com/mock.mp3" }] }
  }, scope)
  try {
    const { taskId } = await submit(scope, "production", { phase: "voice" })
    // 限时等待最终状态，输出真实失败原因。
    async function wait() {
      for (let i = 0; i < 120; i++) {
        const row = await tasks.findUniqueOrThrow({ where: { id: taskId } })
        if (row.completedAt) return row
        await delay(100)
      }
      throw new Error("父任务未恢复")
    }
    const first = await wait()
    assert.match(first.error ?? "", /素材生成失败/)
    await control(scope, taskId, "retry")
    const last = await wait()
    assert.equal(last.status, "completed", last.error ?? "")
    assert.equal(executed, 3)
    assert.ok((await getEpisode(projectId, episode.id))!.doc.scenes[0].lines.every(line => line.audioUrl))
    console.log("配音子任务汇总与部分重试通过")
  } finally {
    await Promise.all(workers.map(worker => worker.close()))
    await closeQueues()
    await prisma.episode.delete({ where: { id: episode.id } })
  }
}
test().then(() => process.exit(0), error => { console.error(error); process.exit(1) })
