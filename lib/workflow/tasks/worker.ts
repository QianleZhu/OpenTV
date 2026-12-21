import { recoverCanvasTasks } from "@/lib/canvas/tasks/worker"
import { follow } from "./follow"
import { currentTask } from "./provider"
import { produce } from "./production"
import { generateCandidate, type CandidateInput } from "./candidate"
// 独立进程按任务恢复操作者的计费与平台凭证。
import { runWithAiCredentials } from "@/lib/ai/credentials"
import { runWithBilling } from "@/lib/credits/context"
import { resolvePlatformCredentials } from "@/lib/credentials/platform"
import { startWorkers, closeQueues } from "./queue"

startWorkers(async task => {
  const credentials = await resolvePlatformCredentials()
  if (!credentials) throw new Error("平台未配置 AI 凭证")
  return currentTask.run(task, () => runWithAiCredentials(credentials, () => runWithBilling({ projectId: task.projectId, userId: task.userId }, async () => {
    if (task.type === "video" || task.type === "review") return follow(task)
    if (task.type === "production") return produce(task)
    if (task.type === "image" || task.type === "audio") return generateCandidate(task.projectId, task.input as CandidateInput)
    throw new Error("未注册的任务类型")
  })))
}).then(workers => {
  // 数据库已受理但尚未送达 Redis 的请求由共享 Worker 补投。
  const recover = () => recoverCanvasTasks().catch(error => console.error("画布补投失败", error))
  void recover()
  const timer = setInterval(recover, 15000)
  // 部署时等待在途作业释放连接。
  async function shutdown() {
    clearInterval(timer)
    await Promise.all(workers.map(worker => worker.close()))
    await closeQueues()
    process.exit(0)
  }
  process.once("SIGTERM", shutdown)
  process.once("SIGINT", shutdown)
})
