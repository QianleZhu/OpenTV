"use client"

// 媒体节点:图片 / 视频 / 音频。三者共享上传 + 卡片 + 工具栏框架,按 kind 渲染不同媒体与功能栏。
// 功能栏(打光/扩图/剪辑/去字幕…)对齐 LibTV,但目前全部占位灰显——各自是独立的 AI 能力,后续逐个接。
// data = { title, url, mediaType, filename }。

import { memo, useRef, useState, type ComponentType } from "react"
import { Handle, NodeToolbar, Position, useReactFlow, type NodeProps } from "@xyflow/react"
import {
  AudioLines,
  Crop,
  Eraser,
  Expand,
  FileText,
  Gauge,
  Grid3x3,
  Image as ImageIcon,
  LayoutGrid,
  Loader2,
  Maximize2,
  Music,
  Rotate3d,
  ScanLine,
  Scissors,
  Sparkles,
  Sun,
  Upload,
  UserRound,
  Video,
  Wand2,
} from "lucide-react"
import { cn } from "@/lib/utils"
import { useCanvas, uploadMedia } from "../canvas-context"

type MediaKind = "image" | "video" | "audio"
type MediaData = { title?: string; url?: string; mediaType?: string; filename?: string }
type Icon = ComponentType<{ className?: string }>

const CONFIG: Record<
  MediaKind,
  { label: string; accept: string; headIcon: Icon; tools: { icon: Icon; label: string }[] }
> = {
  image: {
    label: "图片",
    accept: "image/*",
    headIcon: ImageIcon,
    tools: [
      { icon: UserRound, label: "人像质感" },
      { icon: Maximize2, label: "全景" },
      { icon: Rotate3d, label: "多角度" },
      { icon: Sun, label: "打光" },
      { icon: Grid3x3, label: "九宫格" },
      { icon: Expand, label: "扩图" },
      { icon: LayoutGrid, label: "宫格切分" },
    ],
  },
  video: {
    label: "视频",
    accept: "video/*",
    headIcon: Video,
    tools: [
      { icon: Scissors, label: "剪辑" },
      { icon: Crop, label: "裁剪" },
      { icon: Sparkles, label: "高清" },
      { icon: ScanLine, label: "解析" },
      { icon: Eraser, label: "去字幕" },
      { icon: AudioLines, label: "音频分离" },
      { icon: Wand2, label: "画面编辑" },
    ],
  },
  audio: {
    label: "音频",
    accept: "audio/*",
    headIcon: Music,
    tools: [
      { icon: Scissors, label: "剪辑" },
      { icon: AudioLines, label: "降噪" },
      { icon: FileText, label: "转文字" },
      { icon: Gauge, label: "变速" },
    ],
  },
}

function MediaNode({ id, data, selected, kind }: NodeProps & { kind: MediaKind }) {
  const { updateNodeData } = useReactFlow()
  const { projectId } = useCanvas()
  const d = (data ?? {}) as MediaData
  const cfg = CONFIG[kind]
  const fileRef = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const HeadIcon = cfg.headIcon

  async function onFile(f?: File | null) {
    if (!f) return
    setBusy(true)
    setErr(null)
    try {
      const r = await uploadMedia(projectId, f)
      updateNodeData(id, { url: r.url, mediaType: r.mediaType, filename: r.filename })
    } catch (e) {
      setErr(e instanceof Error ? e.message : "上传失败")
    } finally {
      setBusy(false)
    }
  }

  return (
    <div
      className={cn(
        "w-80 cursor-grab overflow-hidden rounded-2xl border bg-card shadow-sm transition-shadow active:cursor-grabbing",
        selected ? "border-foreground shadow-md ring-1 ring-foreground/10" : "border-border",
      )}
    >
      {selected && d.url && (
        <NodeToolbar position={Position.Top} offset={10}>
          <div className="flex items-center gap-0.5 rounded-xl border border-border bg-card p-1 shadow-lg">
            {cfg.tools.map((t) => (
              <button
                key={t.label}
                disabled
                title={`${t.label}(即将开放)`}
                className="flex h-7 cursor-not-allowed items-center gap-1 rounded-md px-2 text-xs text-muted-foreground/60"
              >
                <t.icon className="h-3.5 w-3.5" />
                {t.label}
              </button>
            ))}
          </div>
        </NodeToolbar>
      )}

      {/* 头部 */}
      <div className="flex items-center gap-2 border-b border-border px-3 py-2">
        <HeadIcon className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
        <input
          value={d.title ?? ""}
          onChange={(e) => updateNodeData(id, { title: e.target.value })}
          placeholder={`未命名${cfg.label}`}
          className="nodrag w-full bg-transparent text-xs font-medium text-ink outline-none placeholder:text-muted-foreground/50"
        />
      </div>

      {/* 媒体 / 空态上传 */}
      <div className="p-2">
        {d.url ? (
          kind === "image" ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={d.url} alt={d.title || d.filename || "图片"} draggable={false} className="w-full rounded-xl object-contain" />
          ) : kind === "video" ? (
            <video src={d.url} controls className="nodrag nowheel w-full rounded-xl" />
          ) : (
            <audio src={d.url} controls className="nodrag w-full" />
          )
        ) : (
          <button
            onClick={() => fileRef.current?.click()}
            disabled={busy}
            className="nodrag flex aspect-video w-full flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-border bg-background text-muted-foreground transition-colors hover:border-foreground/20 hover:text-ink disabled:opacity-60"
          >
            {busy ? <Loader2 className="h-5 w-5 animate-spin" /> : <Upload className="h-5 w-5" />}
            <span className="text-xs">{busy ? "上传中…" : `点击上传${cfg.label}`}</span>
          </button>
        )}
        {err && <p className="mt-1.5 px-1 text-xs text-destructive">{err}</p>}
      </div>

      <input
        ref={fileRef}
        type="file"
        accept={cfg.accept}
        className="hidden"
        onChange={(e) => {
          void onFile(e.target.files?.[0])
          e.target.value = ""
        }}
      />

      <Handle type="target" position={Position.Left} className="!h-2.5 !w-2.5 !border-2 !border-card !bg-muted-foreground" />
      <Handle type="source" position={Position.Right} className="!h-2.5 !w-2.5 !border-2 !border-card !bg-vermilion" />
    </div>
  )
}

export const ImageNode = memo(function ImageNode(props: NodeProps) {
  return <MediaNode {...props} kind="image" />
})
export const VideoNode = memo(function VideoNode(props: NodeProps) {
  return <MediaNode {...props} kind="video" />
})
export const AudioNode = memo(function AudioNode(props: NodeProps) {
  return <MediaNode {...props} kind="audio" />
})
