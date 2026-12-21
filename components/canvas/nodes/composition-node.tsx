"use client"

import dynamic from "next/dynamic"
import { useEffect, useRef, useState } from "react"
import type { NodeProps } from "@xyflow/react"
import { editDuration, type EditDoc } from "@/lib/workflow/edit-schema"
import { useCanvasStore } from "../canvas-context"
import { NodePorts } from "./node-ports"

const Timeline = dynamic(() => import("@/components/workflow/timeline-editor").then(m => m.TimelineEditor), { ssr: false })

// 节点只持有展示信息，完整时间轴在打开时按项目读取。
export function CompositionNode({ id, data }: NodeProps) {
  const setUI = useCanvasStore(s => s.setUI)
  const open = () => setUI({ editId: id })
  return <div onDoubleClick={open} className="w-80 rounded-xl border border-border bg-card p-3 text-ink shadow-sm">
    <NodePorts output={false} />
    <div className="flex items-center justify-between pb-2 text-sm">
      <strong>{String(data.title)}</strong>
      <span>{Number(data.count)} 镜 · {Number(data.seconds).toFixed(1)} 秒</span>
    </div>
    <video muted preload="metadata" className="aspect-video w-full rounded-md bg-ink object-contain" src={String(data.preview)} />
    <button className="nodrag mt-2 w-full rounded-md bg-accent py-2 text-xs" onClick={open}>预览与剪辑</button>
  </div>
}

// 打开工作台时保留底层画布实例和视口。
export function CanvasEditWorkspace() {
  const id = useCanvasStore(s => s.ui.editId)
  return id ? <Workspace key={id} id={id} /> : null
}

// 每次只保存一个版本，保存期间的新修改合并到下一次请求。
function Workspace({ id }: { id: string }) {
  const projectId = useCanvasStore(s => s.projectId)
  const setUI = useCanvasStore(s => s.setUI)
  const graph = useCanvasStore(s => s.graph)
  const url = `/api/projects/${projectId}/canvas/edits/${id}`
  const dialog = useRef<HTMLDialogElement>(null)
  const [job, setJob] = useState<{ id: string; revision: number; status: string; progress: number; error?: string }>()
  const [starting, setStarting] = useState(false)
  const [initial, setInitial] = useState<EditDoc>()
  const [status, setStatus] = useState("读取中…")
  const pending = useRef<EditDoc | null>(null)
  const saving = useRef<Promise<boolean> | null>(null)
  const version = useRef(0)

  useEffect(() => {
    const element = dialog.current!
    element.showModal()
    const controller = new AbortController()
    fetch(url, { signal: controller.signal }).then(async response => {
      if (!response.ok) throw new Error()
      const result = await response.json()
      version.current = result.version
      setInitial(result.doc)
      setStatus("已保存")
    }).catch(() => { if (!controller.signal.aborted) setStatus("读取失败，请重新打开") })
    // 页面关闭时避免丢失尚未提交的时间轴。
    function guard(event: BeforeUnloadEvent) {
      if (pending.current) event.preventDefault()
    }
    window.addEventListener("beforeunload", guard)
    return () => {
      controller.abort()
      element.close()
      window.removeEventListener("beforeunload", guard)
    }
  }, [url])

  // 重开工程恢复最新导出，终态停止轮询。
  useEffect(() => {
    if (starting || job?.status === "completed" || job?.status === "failed") return
    let stopped = false
    let timer: ReturnType<typeof setTimeout>
    async function poll() {
      try {
        const response = await fetch(url + "/exports", { cache: "no-store" })
        if (!response.ok) return
        const current = await response.json()
        if (stopped || !current) return
        setJob(current)
        if (["completed", "failed"].includes(current.status)) return
      } catch {
        // 网络恢复后继续查询同一个任务。
      }
      if (!stopped) timer = setTimeout(poll, 3000)
    }
    void poll()
    return () => {
      stopped = true
      clearTimeout(timer)
    }
  }, [url, starting, job?.status])

  // 写入成功后才更新画布摘要，冲突时保持本地时间轴可编辑。
  async function drain() {
    try {
      while (pending.current) {
        setStatus("保存中…")
        const doc = pending.current
        const response = await fetch(url, { method: "PUT", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ version: version.current, doc }) })
        const result = await response.json()
        if (!response.ok) throw new Error(result.error)
        version.current = result.version
        if (pending.current === doc) pending.current = null
        const clips = doc.tracks.find(t => t.kind === "visual")?.clips ?? []
        graph.updateNodeData(id, { seconds: editDuration(doc) / doc.fps, count: clips.length,
          preview: clips[0]?.asset?.url ?? "" })
      }
      setStatus("已保存")
      return true
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "保存失败")
      return false
    }
  }

  // 返回与重试共用当前写入，避免重复推进版本。
  function save(doc?: EditDoc) {
    if (doc) pending.current = doc
    saving.current ??= drain().finally(() => { saving.current = null })
    return saving.current
  }

  // 等待在途保存完成再冻结版本，后续编辑不影响后台任务。
  async function exportVideo() {
    setStarting(true)
    try {
      if (!await save()) return
      const response = await fetch(url + "/exports", { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ version: version.current }) })
      const result = await response.json()
      if (!response.ok) throw new Error(result.error)
      setJob(result)
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "无法提交导出")
    } finally {
      setStarting(false)
    }
  }

  return <dialog ref={dialog} onCancel={e => e.preventDefault()}
    className="fixed inset-0 m-0 h-dvh max-h-none w-screen max-w-none bg-background text-ink open:flex open:flex-col">
    <header className="flex items-center gap-4 border-b border-border bg-card px-5 py-3 text-sm">
      <button onClick={async () => { if (await save()) setUI({ editId: undefined }) }}>返回画布</button>
      <strong>成片剪辑</strong>
      <span role="status" className="ml-auto text-xs text-muted-foreground">{status}</span>
      {initial && <button onClick={() => void save()}>保存</button>}
      {job?.status === "completed" && <a href={url + "/exports?download=" + job.id}>下载第 {job.revision} 版</a>}
      {job?.status === "failed" && <span role="alert" className="text-xs text-vermilion">{job.error}</span>}
      {initial && <button className="rounded-md bg-ink px-3 py-1.5 text-card" onClick={() => void exportVideo()}
        disabled={starting || job?.status === "running" || job?.status === "queued"}>
        {job?.status === "queued" ? "等待导出" : job?.status === "running" ? "导出 " + job.progress + "%" : "导出 MP4"}
      </button>}
    </header>
    {initial && <Timeline actions={null} initialDoc={initial} projectId={projectId} assetMount={null}
      settings={null} onSelectClip={() => {}} onChange={doc => void save(doc)} />}
  </dialog>
}
