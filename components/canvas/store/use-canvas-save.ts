import { useToast } from "@/components/ui/toast"
import { askAction } from "@/components/ui/action-dialog"
import { useMediaTasks } from "./use-media-tasks"
import { useCallback, useEffect, useRef, useState } from "react"
import { useCanvasApi } from "../canvas-context"
import { flushStoryboards, storyboardStatus } from "../nodes/storyboard-writes"
import { createCanvasSync } from "./canvas-sync"

/// 同步器的生命周期与项目绑定，首次读完本地批次之前不接受画布编辑。
export function useCanvasSave() {
  const toast = useToast()
  const store = useCanvasApi()
  const ref = useRef<ReturnType<typeof createCanvasSync> | null>(null)
  const [ready, setReady] = useState(false)

  useEffect(() => {
    const sync = createCanvasSync(store)
    ref.current = sync
    const { projectId, userId } = store.getState()
    const key = `canvas-view:${userId}:${projectId}`
    try {
      const viewport = JSON.parse(localStorage.getItem(key) ?? "null")
      if (viewport && [viewport.x, viewport.y, viewport.zoom].every(Number.isFinite)) {
        store.setState({ initialViewport: viewport })
      }
    } catch { /* 禁用本地偏好时使用项目初始视口 */ }
    void sync.start().then(() => {
      if (ref.current === sync) setReady(true)
    }).catch(() => {
      if (ref.current === sync) store.getState().setSaveStatus("localError")
    })

    // 刷新与关闭仅在还有未确认的业务数据时提示。
    function guard(event: BeforeUnloadEvent) {
      const { saveStatus } = store.getState()
      if ((saveStatus === "saved" || saveStatus === "readonly") && storyboardStatus(projectId) === "saved") return
      event.preventDefault()
      event.returnValue = true
    }
    window.addEventListener("beforeunload", guard)
    return () => {
      window.removeEventListener("beforeunload", guard)
      ref.current = null
      sync.stop()
    }
  }, [store])

  // 手动重试和工作区导航都必须确认两路数据。
  const flush = useCallback(async function flush(manual = false) {
    const { projectId } = store.getState()
    // 分镜请求可能比图保存慢，返回前再次核对两路最新状态。
    try {
      await flushStoryboards(projectId)
      const saved = await ref.current?.flush(manual)
      return Boolean(saved) && storyboardStatus(projectId) === "saved" && store.getState().saveStatus === "saved"
    } catch {
      return false
    }
  }, [store])
  useMediaTasks(flush)

  // 冲突时用户明确放弃本地编辑后才清除草稿。
  async function discard() {
    const sync = ref.current
    if (!sync || !await askAction("放弃未同步的画布编辑并加载服务器版本？")) return
    try {
      await flushStoryboards(store.getState().projectId)
      await sync.stop(true)
    } catch {
      toast("无法清除草稿，请确认分镜已保存并重试", "error")
      return
    }
    store.getState().setSaveStatus("saved")
    location.reload()
  }
  // 冲突时可先导出固定批次和未提交记录，保留用户两边的工作。
  async function exportDraft() {
    const sync = ref.current
    if (!sync) return
    const draft = await sync.journal.read()
    const { projectId, nodes, edges, buffer } = store.getState()
    const json = JSON.stringify({ projectId, nodes, edges, draft, unsaved: buffer.pending },
      (_, value) => value instanceof Map ? Object.fromEntries(value) : value)
    const link = document.createElement("a")
    link.href = URL.createObjectURL(new Blob([json], { type: "application/json" }))
    link.download = `canvas-${projectId}.json`
    link.click()
    setTimeout(() => URL.revokeObjectURL(link.href), 1000)
  }

  // 冲突决策：保留本地修改并在最新远端版本上提交。
  async function keepLocal() {
    const sync = ref.current
    if (!sync) return false
    const ok = await sync.keepLocal()
    if (!ok) toast("保留本地提交失败（远端仍在更新），请稍后重试或先下载备份", "error")
    return ok
  }
  // 冲突决策：采用服务器最新版本，无需整页刷新。
  async function adoptRemote() {
    const sync = ref.current
    if (!sync || !await askAction("采用服务器最新版本并丢弃本地未同步修改？")) return false
    const ok = await sync.adoptRemote()
    if (!ok) toast("拉取服务器版本失败，请重试", "error")
    return ok
  }

  return { ready, flush, discard, keepLocal, adoptRemote, exportDraft }
}
