"use client"

// 画布上下文:把 projectId 提供给所有自定义节点(节点组件靠它上传媒体等)。
// React Flow 自定义节点只能拿到 data,项目级信息经 Context 下发。

import { createContext, useContext } from "react"

export const CanvasContext = createContext<{ projectId: string }>({ projectId: "" })

export function useCanvas() {
  return useContext(CanvasContext)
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
