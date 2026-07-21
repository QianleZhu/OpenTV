"use client"

// 素材库画廊:展示项目里人工保存(promoted)或上传的资产,按类型筛选。
// 图片走 ImageZoom 缩略图、视频/音频内联播放器,其余给下载链接。

import { useRef, useState } from "react"
import { AudioLines, Download, FileBox, Film, ImageIcon, Loader2, Trash2, Upload } from "lucide-react"
import { ImageZoom } from "./image-zoom"

type Asset = {
  id: string
  kind: string
  url: string | null
  source: string
  createdAt: string
}

const KIND_LABEL: Record<string, string> = {
  image: "图片",
  video: "视频",
  audio: "音频",
  file: "文件",
}
const KIND_ICON: Record<string, React.ComponentType<{ className?: string }>> = {
  image: ImageIcon,
  video: Film,
  audio: AudioLines,
}

function AssetCard({
  asset,
  onDelete,
}: {
  asset: Asset
  onDelete: (id: string) => Promise<void>
}) {
  const url = asset.url ?? undefined
  const [confirming, setConfirming] = useState(false)
  const [deleting, setDeleting] = useState(false)

  return (
    <div className="group relative overflow-hidden rounded-xl border border-border bg-card shadow-sm transition-shadow hover:shadow-md">
      <div className="flex aspect-square items-center justify-center bg-background">
        {asset.kind === "image" && url ? (
          <ImageZoom src={url} alt={asset.kind} className="h-full w-full object-cover" />
        ) : asset.kind === "video" && url ? (
          <video src={url} controls className="h-full w-full object-cover" />
        ) : asset.kind === "audio" && url ? (
          <div className="w-full px-3">
            <AudioLines className="mx-auto mb-2 h-6 w-6 text-muted-foreground/50" />
            <audio src={url} controls className="w-full" />
          </div>
        ) : (
          <FileBox className="h-8 w-8 text-muted-foreground/40" />
        )}
      </div>
      <div className="flex items-center justify-between gap-2 px-2.5 py-2">
        <span className="truncate rounded border border-border bg-background px-1.5 py-0.5 text-[10px] text-muted-foreground">
          {KIND_LABEL[asset.kind] ?? asset.kind}
          {asset.source === "promoted" ? " · 已保存" : ""}
        </span>
        <span className="flex items-center gap-2">
          {url && (
            <a
              href={url}
              target="_blank"
              rel="noopener noreferrer"
              className="text-muted-foreground transition-colors hover:text-ink"
              title="打开 / 下载"
            >
              <Download className="h-3.5 w-3.5" />
            </a>
          )}
          <button
            onClick={() => setConfirming(true)}
            className="text-muted-foreground transition-colors hover:text-destructive"
            title="删除"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        </span>
      </div>

      {/* 删除二次确认(覆盖卡片) */}
      {confirming && (
        <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-3 bg-card/95 p-4 text-center">
          <p className="text-sm text-ink">从素材库删除这个资产?</p>
          <div className="flex items-center gap-2">
            <button
              onClick={async () => {
                setDeleting(true)
                await onDelete(asset.id)
              }}
              disabled={deleting}
              className="inline-flex items-center gap-1.5 rounded-md bg-destructive px-3 py-1.5 text-xs font-medium text-white transition-opacity hover:opacity-90 disabled:opacity-50"
            >
              {deleting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              删除
            </button>
            <button
              onClick={() => setConfirming(false)}
              disabled={deleting}
              className="rounded-md border border-border px-3 py-1.5 text-xs text-muted-foreground hover:text-ink"
            >
              取消
            </button>
          </div>
        </div>
      )}
    </div>
  )
}

export function AssetGallery({
  projectId,
  assets,
}: {
  projectId: string
  assets: Asset[]
}) {
  const [items, setItems] = useState(assets)
  const [filter, setFilter] = useState("all")
  const [error, setError] = useState<string | null>(null)
  const [uploading, setUploading] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)

  async function onFiles(files: FileList | null) {
    if (!files || files.length === 0) return
    setError(null)
    setUploading(true)
    const added: Asset[] = []
    for (const file of Array.from(files)) {
      const fd = new FormData()
      fd.append("file", file)
      try {
        const res = await fetch(`/api/projects/${projectId}/assets`, { method: "POST", body: fd })
        const data = await res.json().catch(() => null)
        if (!res.ok) {
          setError(data?.error ?? `「${file.name}」上传失败`)
          continue
        }
        added.push(data as Asset)
      } catch {
        setError(`「${file.name}」上传失败(网络异常)`)
      }
    }
    if (added.length) setItems((prev) => [...added, ...prev])
    setUploading(false)
    if (fileRef.current) fileRef.current.value = ""
  }

  const uploadButton = (
    <button
      onClick={() => fileRef.current?.click()}
      disabled={uploading}
      className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-ink px-3.5 py-2 text-sm font-medium text-paper transition-opacity hover:opacity-90 disabled:opacity-50"
    >
      {uploading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
      {uploading ? "上传中…" : "上传素材"}
    </button>
  )

  async function remove(id: string) {
    setError(null)
    try {
      const res = await fetch(`/api/projects/${projectId}/assets/${id}`, { method: "DELETE" })
      if (!res.ok) {
        setError("删除失败")
        return
      }
      setItems((prev) => prev.filter((a) => a.id !== id))
    } catch {
      setError("网络异常,请重试")
    }
  }

  const kinds = ["all", ...Array.from(new Set(items.map((a) => a.kind)))]
  const shown = filter === "all" ? items : items.filter((a) => a.kind === filter)

  return (
    <div className="mx-auto w-full max-w-5xl px-5 pb-24 pt-6 sm:px-8 lg:pt-10">
      {/* 隐藏文件选择器:上传按钮触发。图片/视频/音频 */}
      <input
        ref={fileRef}
        type="file"
        multiple
        accept="image/*,video/*,audio/*"
        className="hidden"
        onChange={(e) => onFiles(e.target.files)}
      />
      <div className="flex items-start justify-between gap-3">
        <div>
          <h1 className="font-heading text-2xl font-semibold tracking-tight text-ink sm:text-3xl">素材库</h1>
          <p className="mt-1.5 text-sm text-muted-foreground">
            上传本地图片 / 视频 / 音频,或把工作流跑出的产物「保存到素材库」,都汇总在这里随时取用。
          </p>
        </div>
        {items.length > 0 && uploadButton}
      </div>

      {error && <p className="mt-3 text-xs text-destructive">{error}</p>}

      {items.length === 0 ? (
        <div className="mt-8 flex flex-col items-center gap-3 rounded-xl border border-dashed border-border py-16 text-center">
          <ImageIcon className="h-8 w-8 text-muted-foreground/40" />
          <p className="text-sm text-muted-foreground">
            还没有素材。上传本地文件,或去工作流跑一次后在结果里点「保存到素材库」。
          </p>
          {uploadButton}
        </div>
      ) : (
        <>
          <div className="mt-6 flex flex-wrap gap-2">
            {kinds.map((k) => {
              const active = filter === k
              const count = k === "all" ? items.length : items.filter((a) => a.kind === k).length
              const Icon = k === "all" ? undefined : KIND_ICON[k]
              return (
                <button
                  key={k}
                  onClick={() => setFilter(k)}
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-3.5 py-1.5 text-sm font-medium transition-colors ${
                    active
                      ? "border-ink bg-ink text-paper"
                      : "border-border bg-card text-muted-foreground hover:border-foreground/20 hover:text-ink"
                  }`}
                >
                  {Icon && <Icon className="h-3.5 w-3.5" />}
                  {k === "all" ? "全部" : KIND_LABEL[k] ?? k}
                  <span className="opacity-60">{count}</span>
                </button>
              )
            })}
          </div>

          <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
            {shown.map((a) => (
              <AssetCard key={a.id} asset={a} onDelete={remove} />
            ))}
          </div>
        </>
      )}
    </div>
  )
}
