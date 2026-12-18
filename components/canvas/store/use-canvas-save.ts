import { useEffect } from "react"
import { useReactFlow } from "@xyflow/react"
import { useCanvasApi } from "../canvas-context"

/// 只订阅图的变化，面板交互不重置防抖。沿用整图 PUT 和 updatedAt 乐观锁。
export function useCanvasSave() {
  const store = useCanvasApi()
  const { getViewport } = useReactFlow()
  useEffect(() => {
    const { projectId, setSaveStatus } = store.getState()
    let timer: ReturnType<typeof setTimeout> | undefined
    let saving = false
    let disposed = false

    // 同一项目串行提交，避免连续编辑使用同一个旧版本。
    async function save() {
      timer = undefined
      const { nodes, edges, version, saveStatus } = store.getState()
      if (saving || disposed || saveStatus === "conflict") return
      saving = true
      setSaveStatus("saving")
      try {
        const res = await fetch(`/api/projects/${projectId}/canvas`, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ graph: { nodes, edges, viewport: getViewport() }, baseVersion: version }),
        })
        if (res.status === 409) {
          setSaveStatus("conflict")
          return
        }
        if (!res.ok) throw new Error("画布保存失败")
        const result = await res.json()
        if (!result.version) throw new Error("未返回画布版本")
        const current = store.getState()
        const pending = nodes !== current.nodes || edges !== current.edges
        setSaveStatus(pending ? "pending" : "saved", result.version)
      } catch {
        setSaveStatus("failed")
      } finally {
        saving = false
      }
      // 等待响应时防抖已到期，立即用新版本补存最新图。
      if (!timer && store.getState().saveStatus === "pending") void save()
    }

    const unsubscribe = store.subscribe((state, prev) => {
      if (state.nodes === prev.nodes && state.edges === prev.edges) return
      if (state.saveStatus === "conflict") return
      setSaveStatus("pending")
      clearTimeout(timer)
      timer = setTimeout(save, 800)
    })
    return () => {
      disposed = true
      clearTimeout(timer)
      unsubscribe()
    }
  }, [store, getViewport])
}
