"use client"

import dynamic from "next/dynamic"
import { useEffect, useMemo, useRef, useState } from "react"
import { useReactFlow, type NodeProps } from "@xyflow/react"
import { findClip, originalAudio, replaceVideoSource } from "@/lib/workflow/edit-commands"
import { editDuration, type EditDoc } from "@/lib/workflow/edit-schema"
import type { TimelineEditorActions } from "@/components/workflow/timeline-editor"
import { useToast } from "@/components/ui/toast"
import { useCanvasStore } from "../canvas-context"
import { NodePorts } from "./node-ports"

const Timeline = dynamic(() => import("@/components/workflow/timeline-editor").then(m => m.TimelineEditor), { ssr: false })

type ExportJob = { id: string; revision: number; status: string; progress: number; error?: string }
type SourceMedia = { key: string; kind: "video" | "image" | "audio"; name: string; url: string; originId: string; nodeId?: string }

function parseStoryOrigin(originId?: string): [string, string] | null {
  if (!originId || !originId.startsWith("[")) return null
  try {
    const parsed = JSON.parse(originId)
    if (Array.isArray(parsed) && typeof parsed[0] === "string" && typeof parsed[1] === "string") {
      return [parsed[0], parsed[1]]
    }
  } catch { /* 普通节点 ID */ }
  return null
}

// 节点持有展示信息与实时导出入口，完整时间轴在打开时按项目读取。
export function CompositionNode({ id, data }: NodeProps) {
  const projectId = useCanvasStore(s => s.projectId)
  const setUI = useCanvasStore(s => s.setUI)
  const toast = useToast()
  const url = `/api/projects/${projectId}/canvas/edits/${id}`
  const [job, setJob] = useState<ExportJob | null>(null)
  const [starting, setStarting] = useState(false)
  const open = () => setUI({ editId: id })

  useEffect(() => {
    let stopped = false
    let timer: ReturnType<typeof setTimeout>
    async function poll() {
      try {
        const res = await fetch(url + "/exports", { cache: "no-store" })
        if (!res.ok) return
        const current = (await res.json()) as ExportJob | null
        if (stopped || !current) return
        setJob(current)
        if (["queued", "running"].includes(current.status)) {
          timer = setTimeout(poll, 3000)
        }
      } catch { /* 离线忽略 */ }
    }
    void poll()
    return () => {
      stopped = true
      clearTimeout(timer)
    }
  }, [url, starting])

  async function quickExport() {
    setStarting(true)
    try {
      const latest = await fetch(url, { cache: "no-store" })
      if (!latest.ok) throw new Error("无法读取剪辑工程")
      const { version } = (await latest.json()) as { version: number }
      const res = await fetch(url + "/exports", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ version }),
      })
      const result = (await res.json()) as ExportJob & { error?: string }
      if (!res.ok) throw new Error(result.error ?? "无法提交导出")
      setJob(result)
      toast("已提交后台导出", "success")
    } catch (error) {
      toast(error instanceof Error ? error.message : "导出失败", "error")
    } finally {
      setStarting(false)
    }
  }

  const busy = starting || job?.status === "queued" || job?.status === "running"
  return (
    <div onDoubleClick={open} className="w-80 rounded-xl border border-border bg-card p-3 text-ink shadow-sm">
      <NodePorts output={false} />
      <div className="flex items-center justify-between pb-2 text-sm">
        <strong className="truncate">{String(data.title || "成片")}</strong>
        <span className="shrink-0 text-xs text-muted-foreground">{Number(data.count)} 镜 · {Number(data.seconds).toFixed(1)} 秒</span>
      </div>
      <video
        controls
        preload="metadata"
        className="nodrag aspect-video w-full rounded-md bg-ink object-contain"
        src={String(data.preview || "")}
      />
      <div className="nodrag mt-2 flex items-center gap-2">
        <button className="flex-1 rounded-md bg-accent py-2 text-xs font-medium hover:bg-accent/80" onClick={open}>
          编辑
        </button>
        <button
          disabled={busy}
          className="rounded-md bg-ink px-3 py-2 text-xs font-medium text-paper hover:opacity-90 disabled:opacity-50"
          onClick={() => void quickExport()}
        >
          {job?.status === "queued" ? "排队中" : job?.status === "running" ? `${job.progress}%` : job?.status === "failed" ? "重试导出" : "导出"}
        </button>
      </div>
      {job?.status === "completed" && (
        <a
          href={url + "/exports?download=" + job.id}
          className="nodrag mt-1.5 block text-center text-xs text-vermilion hover:underline"
        >
          下载成片 MP4（第 {job.revision} 版）
        </a>
      )}
      {job?.status === "failed" && (
        <p className="mt-1.5 text-xs text-destructive">{job.error || "导出失败，可重试"}</p>
      )}
    </div>
  )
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
  const nodes = useCanvasStore(s => s.nodes)
  const flow = useReactFlow()
  const toast = useToast()
  const url = `/api/projects/${projectId}/canvas/edits/${id}`
  const dialog = useRef<HTMLDialogElement>(null)
  const timelineRef = useRef<TimelineEditorActions>(null)
  const [job, setJob] = useState<ExportJob>()
  const [starting, setStarting] = useState(false)
  const [initial, setInitial] = useState<EditDoc>()
  const [currentDoc, setCurrentDoc] = useState<EditDoc>()
  const [selectedClipId, setSelectedClipId] = useState<string>()
  const [replacingSource, setReplacingSource] = useState(false)
  const [storyVideos, setStoryVideos] = useState<Record<string, { url: string; name: string }>>({})
  const [status, setStatus] = useState("读取中…")
  const pending = useRef<EditDoc | null>(null)
  const saving = useRef<Promise<boolean> | null>(null)
  const version = useRef(0)

  const compNode = nodes.find(n => n.id === id)
  const compTitle = String((compNode?.data as { title?: string } | undefined)?.title || "成片剪辑")

  // 收集当前画布上的视频、图片与音频素材供左栏浏览与插入。
  const canvasMedia = useMemo<SourceMedia[]>(() => {
    const items: SourceMedia[] = []
    for (const node of nodes) {
      if (!["video", "image", "audio"].includes(node.type ?? "")) continue
      const data = (node.data ?? {}) as { url?: string; title?: string; filename?: string; scriptNodeId?: string; shotId?: string }
      const kind = node.type as "video" | "image" | "audio"
      if (data.url) {
        items.push({
          key: node.id,
          kind,
          name: data.title || data.filename || `${kind}-${node.id.slice(0, 4)}`,
          url: data.url,
          originId: node.id,
          nodeId: node.id,
        })
      }
    }
    for (const [originId, info] of Object.entries(storyVideos)) {
      items.push({
        key: "story:" + originId,
        kind: "video",
        name: info.name,
        url: info.url,
        originId,
      })
    }
    return items
  }, [nodes, storyVideos])

  // 读取涉及的分镜记录，用于左栏分镜素材展示与「有新版本」检测。
  useEffect(() => {
    const scriptIds = new Set<string>()
    for (const node of nodes) {
      if (node.type === "script") scriptIds.add(node.id)
      const sid = (node.data as { scriptNodeId?: string } | undefined)?.scriptNodeId
      if (typeof sid === "string") scriptIds.add(sid)
    }
    if (!scriptIds.size) return
    let cancelled = false
    void Promise.all([...scriptIds].map(async scriptId => {
      try {
        const res = await fetch(`/api/projects/${projectId}/storyboard?nodeId=${encodeURIComponent(scriptId)}`, { cache: "no-store" })
        if (!res.ok) return []
        const rec = (await res.json()) as { shots?: { id: string; videoUrl?: string }[] } | null
        return (rec?.shots ?? [])
          .filter(s => s.videoUrl)
          .map((s, idx) => [JSON.stringify([scriptId, s.id]), { url: s.videoUrl!, name: `分镜第 ${idx + 1} 镜` }] as const)
      } catch {
        return []
      }
    })).then(lists => {
      if (cancelled) return
      setStoryVideos(Object.fromEntries(lists.flat()))
    })
    return () => { cancelled = true }
  }, [projectId, nodes])

  useEffect(() => {
    const element = dialog.current!
    element.showModal()
    const controller = new AbortController()
    fetch(url, { signal: controller.signal }).then(async response => {
      if (!response.ok) throw new Error()
      const result = await response.json()
      version.current = result.version
      setInitial(result.doc)
      setCurrentDoc(result.doc)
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
    if (doc) {
      pending.current = doc
      setCurrentDoc(doc)
    }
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

  // 返回画布时选中当前成片节点，保持原视口上下文。
  async function returnToCanvas(focusNodeId?: string) {
    if (!await save()) return
    const targetId = focusNodeId ?? id
    setUI({ editId: undefined })
    graph.onNodesChange(graph.getNodes().map(n => ({ type: "select" as const, id: n.id, selected: n.id === targetId })))
    if (focusNodeId && graph.getNode(focusNodeId)) {
      setTimeout(() => void flow.fitView({ nodes: [{ id: focusNodeId }], duration: 300, maxZoom: 1.2, padding: 0.4 }), 50)
    }
  }

  // 检测选中片段的原始分镜或画布节点是否有更新版本。
  const selectedClip = currentDoc && selectedClipId ? findClip(currentDoc, selectedClipId)?.clip : undefined
  const selectedPair = currentDoc && selectedClipId ? originalAudio(currentDoc, selectedClipId) : undefined
  const latestOrigin = useMemo(() => {
    if (!selectedClip || selectedClip.kind !== "video" || !selectedClip.originId) return null
    const storyPair = parseStoryOrigin(selectedClip.originId)
    if (storyPair) {
      const [scriptId, shotId] = storyPair
      const matched = storyVideos[selectedClip.originId]
      const shotNode = nodes.find(n => n.type === "video" && n.data.scriptNodeId === scriptId && n.data.shotId === shotId)
      return {
        nodeId: shotNode?.id ?? scriptId,
        latestUrl: matched?.url,
        name: matched?.name ?? selectedClip.asset.name,
      }
    }
    const sourceNode = nodes.find(n => n.id === selectedClip.originId && n.type === "video")
    if (!sourceNode) return null
    const srcUrl = (sourceNode.data as { url?: string; title?: string }).url
    const srcTitle = (sourceNode.data as { title?: string }).title
    return { nodeId: sourceNode.id, latestUrl: srcUrl, name: srcTitle || selectedClip.asset.name }
  }, [selectedClip, storyVideos, nodes])

  const hasNewVersion = Boolean(
    selectedClip?.kind === "video" && latestOrigin?.latestUrl && latestOrigin.latestUrl !== selectedClip.asset.url,
  )

  // 用新版视频替换选中片段，保留取用范围、位置、音量；已分离原声时支持保留或同步替换。
  async function applyNewVersion(audioMode: "keep" | "replace") {
    if (!selectedClip || selectedClip.kind !== "video" || !latestOrigin?.latestUrl || !timelineRef.current) return
    setReplacingSource(true)
    try {
      const { measureSource } = await import("@/components/workflow/edit-assets")
      const nextFrames = await measureSource(latestOrigin.latestUrl, "video")
      let nextAudioUrl: string | undefined
      if (audioMode === "replace" && selectedPair) {
        const res = await fetch(`/api/projects/${projectId}/extract-audio`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ videoUrl: latestOrigin.latestUrl, purpose: "edit" }),
        })
        const json = (await res.json().catch(() => null)) as { url?: string; error?: string } | null
        if (!res.ok || !json?.url) throw new Error(json?.error || "提取新版原声失败")
        nextAudioUrl = json.url
      }
      timelineRef.current.commitDoc(doc =>
        replaceVideoSource(doc, selectedClip.id, latestOrigin.latestUrl!, nextFrames, latestOrigin.name, audioMode, nextAudioUrl),
      )
      toast("已替换为新版镜头", "success")
    } catch (error) {
      toast(error instanceof Error ? error.message : "替换失败", "error")
    } finally {
      setReplacingSource(false)
    }
  }

  const inspectorExtra = selectedClip?.kind === "video" && latestOrigin ? (
    <div className="space-y-2 border-b border-border p-3 text-xs">
      <div className="flex items-center justify-between gap-2">
        <span className="font-medium text-ink">镜头来源</span>
        <button
          type="button"
          className="text-vermilion hover:underline"
          onClick={() => void returnToCanvas(latestOrigin.nodeId)}
        >
          定位原始镜头
        </button>
      </div>
      {hasNewVersion && latestOrigin.latestUrl && (
        <div className="space-y-2 rounded-lg border border-vermilion/30 bg-vermilion/5 p-2">
          <p className="font-medium text-vermilion">检测到有新版本，确认后才替换当前片段</p>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <span className="mb-1 block text-[10px] text-muted-foreground">当前版本</span>
              <video controls muted src={selectedClip.asset.url} className="aspect-video w-full rounded bg-ink object-contain" />
            </div>
            <div>
              <span className="mb-1 block text-[10px] text-vermilion">最新生成</span>
              <video controls muted src={latestOrigin.latestUrl} className="aspect-video w-full rounded bg-ink object-contain" />
            </div>
          </div>
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              disabled={replacingSource}
              onClick={() => void applyNewVersion("keep")}
              className="rounded-md bg-ink px-2.5 py-1 text-[11px] font-medium text-paper disabled:opacity-50"
            >
              {replacingSource ? "处理中…" : selectedPair ? "替换画面（保留原声）" : "采用新版"}
            </button>
            {selectedPair && (
              <button
                type="button"
                disabled={replacingSource}
                onClick={() => void applyNewVersion("replace")}
                className="rounded-md border border-border bg-card px-2.5 py-1 text-[11px] text-ink hover:bg-accent disabled:opacity-50"
              >
                同步替换原声
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  ) : null

  function handleInsertMedia(item: SourceMedia) {
    void timelineRef.current?.insertMedia(item.kind, item.url, item.name)
  }

  return (
    <dialog
      ref={dialog}
      onCancel={e => e.preventDefault()}
      className="fixed inset-0 m-0 h-dvh max-h-none w-screen max-w-none bg-background text-ink open:flex open:flex-col"
    >
      <header className="flex items-center gap-4 border-b border-border bg-card px-5 py-3 text-sm">
        <button onClick={() => void returnToCanvas()} className="text-muted-foreground hover:text-ink">返回画布</button>
        <strong>{compTitle}</strong>
        <span role="status" className="ml-auto text-xs text-muted-foreground">{status}</span>
        {initial && <button onClick={() => void save()} className="text-xs hover:text-vermilion">保存</button>}
        {job?.status === "completed" && <a href={url + "/exports?download=" + job.id} className="text-xs text-vermilion hover:underline">下载第 {job.revision} 版</a>}
        {job?.status === "failed" && <span role="alert" className="text-xs text-destructive">{job.error}</span>}
        {initial && (
          <button
            className="rounded-md bg-ink px-3 py-1.5 text-xs font-medium text-paper disabled:opacity-50"
            onClick={() => void exportVideo()}
            disabled={starting || job?.status === "running" || job?.status === "queued"}
          >
            {job?.status === "queued" ? "等待导出" : job?.status === "running" ? "导出 " + job.progress + "%" : "导出 MP4"}
          </button>
        )}
      </header>
      <div className="flex min-h-0 flex-1 overflow-hidden">
        <aside className="flex w-56 shrink-0 flex-col border-r border-border bg-card">
          <div className="border-b border-border px-3 py-2 text-xs font-medium text-ink">
            画布与分镜素材
          </div>
          <div className="min-h-0 flex-1 space-y-1.5 overflow-y-auto p-2 text-xs">
            {canvasMedia.length === 0 ? (
              <p className="px-1 py-2 text-muted-foreground">画布中暂无可用媒体</p>
            ) : (
              canvasMedia.map(item => (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => handleInsertMedia(item)}
                  className="flex w-full items-center gap-2 rounded-lg border border-border bg-background p-1.5 text-left transition-colors hover:border-foreground/30 hover:bg-accent"
                  title="点击添加到当前选中轨道"
                >
                  {item.kind === "video" ? (
                    <video muted preload="metadata" src={item.url} className="h-9 w-14 shrink-0 rounded bg-ink object-cover" />
                  ) : item.kind === "image" ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={item.url} alt="" className="h-9 w-14 shrink-0 rounded object-cover" />
                  ) : (
                    <span className="grid h-9 w-14 shrink-0 place-items-center rounded bg-accent text-[10px] text-muted-foreground">音频</span>
                  )}
                  <span className="min-w-0 flex-1 truncate">{item.name}</span>
                </button>
              ))
            )}
          </div>
        </aside>
        {initial && (
          <Timeline
            actions={timelineRef}
            initialDoc={initial}
            projectId={projectId}
            assetMount={null}
            settings={null}
            inspectorExtra={inspectorExtra}
            onSelectClip={setSelectedClipId}
            onChange={doc => void save(doc)}
          />
        )}
      </div>
    </dialog>
  )
}
