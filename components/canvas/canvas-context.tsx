"use client"

import { createContext, useContext } from "react"
import { useStore } from "zustand"
import type { createCanvasStore } from "./store/canvas-store"

type CanvasStore = ReturnType<typeof createCanvasStore>
export const CanvasContext = createContext<CanvasStore | null>(null)

/// Context 只提供稳定的实例，业务订阅由选择器控制。
export function useCanvasApi() {
  const store = useContext(CanvasContext)
  if (!store) throw new Error("画布组件必须位于画布上下文内")
  return store
}

/// 只订阅当前组件使用的状态。
export function useCanvasStore<T>(selector: (state: ReturnType<CanvasStore["getState"]>) => T) {
  return useStore(useCanvasApi(), selector)
}

/// 画布内上传媒体(图片/视频/音频),返回 { url, mediaType, filename, kind }
export async function uploadMedia(
  projectId: string,
  file: File,
): Promise<{ url: string; mediaType: string; filename: string; kind: "image" | "video" | "audio" }> {
  const form = new FormData()
  form.append("file", file)
  const res = await fetch(`/api/projects/${projectId}/upload`, { method: "POST", body: form })
  if (!res.ok) {
    const p = (await res.json().catch(() => ({}))) as { error?: string }
    throw new Error(p.error ?? "上传失败")
  }
  return res.json()
}
