"use client"

// 使用现有素材库与上传接口，从浏览器解码器读取可用的源素材帧。
import { useRef, useState } from "react"
import { Input } from "@base-ui/react/input"
import { FolderOpen, Upload } from "lucide-react"
import { Button } from "@/components/ui/button"
import { AssetLibrary } from "@/components/canvas/asset-library"
import { uid } from "@/lib/uid"
import { EDIT_FPS, type EditClip } from "@/lib/workflow/edit-schema"

export type MediaKind = "image" | "video" | "audio"

// 浏览器验证素材能解码并读取真实时长，按成片帧率量化源出点。
export function measureSource(url: string, kind: "video" | "audio", onSize?: (width: number, height: number) => void) {
  return new Promise<number>((resolve, reject) => {
    // 元素只用于解码，页面播放统一由 Remotion 控制。
    const media = document.createElement(kind)
    const timer = window.setTimeout(() => done(), 15000)
    function done(duration?: number) {
      window.clearTimeout(timer)
      media.onloadedmetadata = null
      media.onerror = null
      media.removeAttribute("src")
      media.load()
      if (duration && Number.isFinite(duration)) resolve(Math.max(1, Math.floor(duration * EDIT_FPS)))
      else reject(new Error("无法读取媒体时长，请检查素材编码或换用其他文件"))
    }
    media.preload = "metadata"
    media.onloadedmetadata = () => {
      // 首镜尺寸决定画布成片画幅，与时长共用一次元数据读取。
      if (onSize && media instanceof HTMLVideoElement) onSize(media.videoWidth, media.videoHeight)
      done(media.duration)
    }
    media.onerror = () => done()
    media.src = url
  })
}

// 用实测时长创建片段，图片使用默认三秒。
export async function mediaClip(kind: MediaKind, url: string, name: string, startFrame: number, knownFrames?: number): Promise<EditClip> {
  const base = { id: uid(), asset: { url, name }, startFrame }
  if (kind === "image") return { ...base, kind, durationInFrames: EDIT_FPS * 3 }
  const sourceFrames = knownFrames ?? await measureSource(url, kind)
  return { ...base, kind, durationInFrames: sourceFrames, sourceFrames, sourceInFrame: 0, volume: 1, muted: false }
}

// 文件选择器由项目按钮触发，上传完成后仍可在素材库中再次选取。
export function EditAssets({ projectId, kinds, label, onPick, onError }: {
  projectId: string; kinds: MediaKind[]; label: string
  onPick: (kind: MediaKind, url: string, name: string) => void
  onError: (message: string) => void
}) {
  const file = useRef<HTMLInputElement>(null)
  const [open, setOpen] = useState(false)
  const [uploading, setUploading] = useState(false)

  // 文件统一通过素材库入口上传，入轨时读取媒体时长。
  async function upload(selected?: File) {
    if (!selected) return
    setUploading(true)
    try {
      const body = new FormData()
      body.set("file", selected)
      const response = await fetch(`/api/projects/${projectId}/assets`, { method: "POST", body })
      const asset = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(asset.error ?? "上传素材失败")
      onPick(asset.kind, asset.url, selected.name)
    } catch (error) {
      onError(error instanceof Error ? error.message : "上传素材失败")
    } finally {
      setUploading(false)
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-1">
      <Button size="xs" variant="outline" onClick={() => setOpen(true)} disabled={uploading}><FolderOpen />{label}</Button>
      <Button size="xs" variant="outline" onClick={() => file.current?.click()} disabled={uploading}>
        <Upload />{uploading ? "上传中…" : "上传素材"}
      </Button>
      <Input ref={file} type="file" tabIndex={-1} className="hidden" accept={kinds.map((kind) => `${kind}/*`).join(",")}
        onChange={(event) => {
          const selected = event.currentTarget.files?.[0]
          event.currentTarget.value = ""
          void upload(selected)
        }} />
      {open && <AssetLibrary workspace projectId={projectId} onClose={() => setOpen(false)} onAdd={() => undefined}
        pick={{ kinds, label: "选用素材", onPick: (url, item) => {
          const kind = item.kind as MediaKind
          const name = typeof item.meta?.name === "string" ? item.meta.name : `${{ image: "图片", video: "视频", audio: "音频" }[kind]} · ${item.id.slice(-6)}`
          onPick(kind, url, name)
        } }} />}
    </div>
  )
}
