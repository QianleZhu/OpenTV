// 单集导出在 Node 服务启动时恢复排队任务。
export async function register() {
  // Next 分开编译 Edge 和 Node 的入口，只有 Node 分支能引用子进程。
  if (process.env.NEXT_RUNTIME === "nodejs") {
    if (process.env.NEXT_PHASE === "phase-production-build") return
    const { startEpisodeExportWorker } = await import("@/lib/workflow/export-worker")
    startEpisodeExportWorker()
  }
}
