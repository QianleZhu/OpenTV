"use client"

// 提交成片导出，按任务 ID 跟踪进度并保留可重新下载的记录。
import { Popover } from "@base-ui/react/popover"
import { Download, Film, History } from "lucide-react"
import { useEffect, useState } from "react"
import { Button } from "@/components/ui/button"
import { useToast } from "@/components/ui/toast"

type Job = {
  id: string
  revision: number
  status: "queued" | "running" | "failed" | "completed"
  progress: number
  error: string | null
  downloadable: boolean
}
type SaveSnapshot = <T>(submit: (revision: number) => Promise<T>) => Promise<T | null>

// 近期记录通过集列表接口恢复，未完成项再按 ID 轮询。
export function EditExport({ projectId, episodeId, withSavedSnapshot }: {
  projectId: string; episodeId: string; withSavedSnapshot: SaveSnapshot
}) {
  const endpoint = `/api/projects/${projectId}/episodes/${episodeId}/edit/exports`
  const [jobs, setJobs] = useState<Job[]>([])
  const [starting, setStarting] = useState(false)
  const [retrying, setRetrying] = useState<string | null>(null)
  const [loadError, setLoadError] = useState(false)
  const toast = useToast()
  const pendingIds = jobs.filter((job) => job.status === "queued" || job.status === "running").map((job) => job.id).join(",")

  useEffect(() => {
    const controller = new AbortController()
    void fetch(endpoint, { signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error("导出记录读取失败")
        const body = (await response.json()) as { jobs: Job[] }
        if (!controller.signal.aborted) setJobs((current) => [...current, ...body.jobs.filter((job) => !current.some((item) => item.id === job.id))])
      })
      .catch(() => { if (!controller.signal.aborted) setLoadError(true) })
    return () => controller.abort()
  }, [endpoint])

  useEffect(() => {
    if (!pendingIds) return
    const controller = new AbortController()
    let busy = false
    const timer = setInterval(async () => {
      if (busy) return
      busy = true
      try {
        const updates = await Promise.all(pendingIds.split(",").map(async (id) => {
          const response = await fetch(`${endpoint}/${id}`, { signal: controller.signal })
          return response.ok ? (await response.json() as { job: Job }).job : null
        }))
        if (!controller.signal.aborted) setJobs((current) => current.map((item) => updates.find((job) => job?.id === item.id) ?? item))
      } catch {
        // 保留上次进度，下一次轮询继续。
      } finally {
        busy = false
      }
    }, 1800)
    return () => { controller.abort(); clearInterval(timer) }
  }, [endpoint, pendingIds])

  // 固定点击时的版本后排队，等任务 ID 返回即可继续剪辑。
  async function start() {
    setStarting(true)
    try {
      const job = await withSavedSnapshot(async (revision) => {
        const response = await fetch(endpoint, {
          method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ revision }),
        })
        const result = await response.json().catch(() => ({}))
        if (!response.ok) throw new Error(result.error ?? "导出提交失败")
        return result.job as Job
      })
      if (job) setJobs((items) => [job, ...items])
    } catch (error) {
      toast(error instanceof Error ? error.message : "导出提交失败", "error")
    } finally {
      setStarting(false)
    }
  }

  // 只重试该任务的原版本。
  async function retry(id: string) {
    setRetrying(id)
    try {
      const response = await fetch(`${endpoint}/${id}`, { method: "POST" })
      const result = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(result.error ?? "重试失败")
      setJobs((items) => items.map((job) => job.id === id ? result.job : job))
    } catch (error) {
      toast(error instanceof Error ? error.message : "重试失败", "error")
    } finally {
      setRetrying(null)
    }
  }

  const latest = jobs[0]
  const status = (job: Job) => ({ queued: "排队中", running: `渲染中 · ${job.progress}%`, failed: "导出失败", completed: "可下载" }[job.status])
  return (
    <div className="flex items-center gap-1.5">
      <Button size="sm" disabled={starting} onClick={() => void start()}><Film />{starting ? "正在提交…" : "导出 MP4"}</Button>
      <Popover.Root>
        <Popover.Trigger render={<Button variant="outline" size="sm" aria-label="导出记录" />}>
          <History />{latest ? status(latest) : "导出记录"}
        </Popover.Trigger>
        <Popover.Portal>
          <Popover.Positioner sideOffset={6} align="end" className="z-50">
            <Popover.Popup className="w-72 rounded-lg border border-border bg-card p-2 shadow-lg">
              <Popover.Title className="px-2 py-1 text-sm font-medium">导出记录</Popover.Title>
              {jobs.length === 0 && <p className="px-2 py-2 text-xs text-muted-foreground">{loadError ? "导出记录读取失败" : "暂无导出记录"}</p>}
              <ul className="max-h-72 space-y-1 overflow-y-auto">
                {jobs.map((job) => (
                  <li key={job.id} className="rounded-md bg-accent/50 p-2 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span>第 {job.revision} 版 · {status(job)}</span>
                      {job.downloadable && <Button render={<a href={`${endpoint}/${job.id}?download=1`} />} nativeButton={false} size="xs" variant="outline"><Download />下载</Button>}
                      {job.status === "failed" && <Button size="xs" variant="outline" disabled={!!retrying} onClick={() => void retry(job.id)}>重试</Button>}
                    </div>
                    {job.error && <p className="mt-1 break-words text-destructive">{job.error}</p>}
                  </li>
                ))}
              </ul>
            </Popover.Popup>
          </Popover.Positioner>
        </Popover.Portal>
      </Popover.Root>
    </div>
  )
}
