"use client"

import { useRef, useState } from "react"
import { useReactFlow } from "@xyflow/react"
import { uid } from "@/lib/uid"
import { assemble, type Measured, type Source } from "@/lib/canvas/edit"
import { editDuration } from "@/lib/workflow/edit-schema"
import { useToast } from "@/components/ui/toast"
import { useCanvasStore } from "../canvas-context"

// 分镜组、单视频和多选共用成片创建入口。
export function ComposeVideo({ ids, sources, label, onDone }: { ids: string[]; sources: Source[]; label: string; onDone?: () => void }) {
  const projectId = useCanvasStore(s => s.projectId)
  const graph = useCanvasStore(s => s.graph)
  const setUI = useCanvasStore(s => s.setUI)
  const flow = useReactFlow()
  const [busy, setBusy] = useState(false)
  const toast = useToast()

  // 先读元数据并确认缺镜，再创建独立工程和画布连线。
  async function compose() {
    const missing = sources.filter(s => !s.url).map(s => s.name)
    if (missing.length && !window.confirm(`${missing.join("、")} 尚未完成，仅合成已完成镜头？`)) return
    setBusy(true)
    try {
      const { measureSource } = await import("@/components/workflow/edit-assets")
      const measured: Measured[] = []
      let mixed = false
      for (const source of sources) {
        if (!source.url) continue
        let aspect: Measured["aspect"] = "16:9"
        try {
          const frames = await measureSource(source.url, "video", (w, h) => {
            aspect = w === h ? "1:1" : w > h ? "16:9" : "9:16"
            if (w !== h && w * 9 !== h * 16 && w * 16 !== h * 9) mixed = true
          })
          measured.push({ ...source, url: source.url, frames, aspect })
        } catch {
          if (!window.confirm(`${source.name} 无法读取，跳过此镜头？`)) return
        }
      }
      if (!measured.length) throw new Error("没有可用视频")
      if ((mixed || measured.some(m => m.aspect !== measured[0].aspect)) &&
        !window.confirm(`按 ${measured[0].aspect} 合成并完整显示画面，空白区域保留黑边。继续？`)) return
      const doc = assemble(measured)
      const id = uid()
      const response = await fetch(`/api/projects/${projectId}/canvas/edits/${id}`, {
        method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ version: 0, doc }),
      })
      if (!response.ok) throw new Error("无法创建剪辑工程")
      const bounds = flow.getNodesBounds(ids)
      const position = { x: bounds.x + bounds.width + 100, y: bounds.y }
      graph.insertGraph({ id, type: "composition", position, data: {
        title: "成片", preview: measured[0].url, count: measured.length, seconds: editDuration(doc) / doc.fps,
      } }, ids.filter(key => graph.getNode(key)).map(source => ({ id: uid(), type: "flow", source, target: id })))
      onDone?.()
      if (label === "剪辑") setUI({ editId: id })
      else void flow.setCenter(position.x + 160, position.y + 120, { zoom: flow.getZoom(), duration: 300 })
    } catch (error) {
      toast(error instanceof Error ? error.message : "创建失败", "error")
    } finally {
      setBusy(false)
    }
  }

  return <button type="button" disabled={busy || !sources.some(s => s.url)} onClick={() => void compose()}
    className="pointer-events-auto rounded-lg bg-card px-3 py-2 text-xs text-ink hover:bg-accent disabled:opacity-50">
    {busy ? "读取时长…" : label}
  </button>
}

// 框选视频按画布从左到右排列，保留每个源节点的稳定编号。
export function ComposeSelection() {
  const selected = useCanvasStore(s => s.selectedNodeIds)
  const graph = useCanvasStore(s => s.graph)
  if (selected.length < 2) return null
  const videos = selected.map(id => graph.getNode(id)).filter(n => n?.type === "video" && n.data.url)
    .sort((a, b) => a!.position.x - b!.position.x || a!.position.y - b!.position.y)
  if (videos.length < 2) return null
  const sources = videos.map((n, i) => ({ originId: n!.id, url: String(n!.data.url), name: String(n!.data.title || "视频 " + (i + 1)) }))
  return <OrderVideos key={sources.map(s => s.originId).join(",")} sources={sources} />
}

// 保留用户拖动后的顺序，键盘用户也可通过上下移动调整。
function OrderVideos({ sources }: { sources: Source[] }) {
  const modal = useRef<HTMLDialogElement>(null)
  const [items, setItems] = useState(sources)
  const from = useRef(0)
  // 按落点重排，保留片段的来源编号。
  function move(index: number, to: number) {
    const next = items.slice()
    const [item] = next.splice(index, 1)
    next.splice(to, 0, item)
    setItems(next)
  }
  return <>
    <button className="pointer-events-auto rounded-full border border-border bg-card px-3 py-2 text-xs text-ink"
      onClick={() => modal.current?.showModal()}>合成 {items.length} 段视频</button>
    <dialog ref={modal} className="pointer-events-auto m-auto w-96 rounded-xl bg-card p-4 text-sm text-ink shadow-lg backdrop:bg-ink/30">
      <h2 className="mb-2 font-medium">拖动视频调整顺序</h2>
      <div className="max-h-[60vh] overflow-y-auto">
        {items.map((item, i) => <div key={item.originId} draggable onDragStart={() => { from.current = i }}
          onDragOver={e => e.preventDefault()} onDrop={() => move(from.current, i)}
          className="flex cursor-grab items-center gap-2 border-b border-border py-2">
          <span>{i + 1}</span>
          <video muted preload="metadata" className="h-12 w-20 rounded object-cover" src={item.url} />
          <span className="flex-1 truncate">{item.name}</span>
          <button disabled={!i} aria-label="上移" onClick={() => move(i, i - 1)}>↑</button>
          <button disabled={i === items.length - 1} aria-label="下移" onClick={() => move(i, i + 1)}>↓</button>
        </div>)}
      </div>
      <div className="mt-3 flex justify-end gap-3">
        <button onClick={() => modal.current?.close()}>取消</button>
        <ComposeVideo ids={items.map(s => s.originId)} sources={items} label="确认合成" onDone={() => modal.current?.close()} />
      </div>
    </dialog>
  </>
}
