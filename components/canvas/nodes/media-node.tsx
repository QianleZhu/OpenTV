"use client"

// 媒体节点:图片(AI 生图)/ 视频(AI 生视频)/ 音频(上传)。
// 图片/视频是「生成节点」:接收输入(连线进来的图片 = 参考图,文本 = 提示词)+ 底部 composer
//   (提示词 + 参数条:模型/模式/画幅/分辨率/时长/音频)→ 生成;也支持上传直接填充。
// 参数存 node.data(随画布持久化);顶部功能栏(打光/扩图/剪辑/去字幕…)对齐 LibTV,
// 均为独立 AI 能力,当前占位灰显,后续逐个接。

import { memo, useRef, useState, type ComponentType } from "react"
import { NodeToolbar, Position, useNodeConnections, useNodesData, useReactFlow, type NodeProps } from "@xyflow/react"
import {
  ArrowUp,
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
  Volume2,
  VolumeX,
  Wand2,
} from "lucide-react"
import { cn } from "@/lib/utils"
import { modelOptions, videoModelOptions, videoDurationRange } from "@/lib/ai/model-registry"
import { useCanvas, uploadMedia } from "../canvas-context"
import { NodePorts } from "./node-ports"
import { Dropdown } from "./dropdown"

type MediaKind = "image" | "video" | "audio"
type MediaData = {
  title?: string
  url?: string
  mediaType?: string
  filename?: string
  // 生成配置(图片/视频节点)
  prompt?: string
  model?: string
  mode?: "ref" | "i2v" // 视频:全能参考 / 首尾帧
  aspectRatio?: string
  quality?: string
  duration?: number
  audio?: boolean
}
type Icon = ComponentType<{ className?: string }>

const IMAGE_MODELS = modelOptions("image")
const ASPECTS = ["16:9", "9:16", "1:1"].map((v) => ({ value: v, label: v }))
const QUALITIES = ["480p", "720p", "1080p"].map((v) => ({ value: v, label: v }))
const MODES = [
  { value: "ref", label: "全能参考" },
  { value: "i2v", label: "首尾帧" },
]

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
  const [busy, setBusy] = useState(false) // 上传
  const [genBusy, setGenBusy] = useState(false) // 生成
  const [err, setErr] = useState<string | null>(null)
  const HeadIcon = cfg.headIcon
  const isGen = kind !== "audio" // 图片/视频是生成节点

  // 输入 = 连线:图片节点(url)→ 参考图(编号 图片1..N);文本节点 → 提示词兜底
  const connections = useNodeConnections({ handleType: "target", id })
  const sources = useNodesData(connections.map((c) => c.source))
  const refImages = sources
    .filter((s) => s?.type === "image")
    .map((s) => {
      const dd = (s?.data ?? {}) as MediaData
      return dd.url ? { url: dd.url, name: dd.title || dd.filename || "图片" } : null
    })
    .filter((x): x is { url: string; name: string } => !!x)
  const inputText = sources
    .filter((s) => s?.type === "text")
    .map((s) => (((s?.data as { content?: string } | undefined)?.content) ?? "").replace(/<[^>]+>/g, " ").trim())
    .filter(Boolean)
    .join("\n")

  // 视频参数(带默认值;改动即存 node.data)
  const mode = d.mode ?? "ref"
  const videoModels = videoModelOptions(mode === "i2v" ? "i2v" : "ref")
  const videoModel = videoModels.some((m) => m.value === d.model) ? d.model : videoModels[0]?.value
  const [minDur, maxDur] = videoDurationRange(videoModel)
  const duration = Math.min(maxDur, Math.max(minDur, d.duration ?? 8))
  const imageModel = d.model && IMAGE_MODELS.some((m) => m.value === d.model) ? d.model : IMAGE_MODELS[0]?.value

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

  async function generate() {
    if (genBusy) return
    const prompt = (d.prompt || inputText).trim()
    if (!prompt) return
    setGenBusy(true)
    setErr(null)
    try {
      const res = await fetch(
        `/api/projects/${projectId}/generate/${kind === "image" ? "image" : "video"}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(
            kind === "image"
              ? { prompt, model: imageModel, imageUrls: refImages.map((r) => r.url), size: d.aspectRatio ?? "16:9" }
              : {
                  prompt,
                  model: videoModel,
                  imageUrls: refImages.map((r) => r.url),
                  durationSec: duration,
                  aspectRatio: d.aspectRatio ?? "16:9",
                  quality: d.quality ?? "720p",
                  generateAudio: d.audio ?? true,
                },
          ),
        },
      )
      const j = (await res.json().catch(() => null)) as { url?: string; error?: string } | null
      if (!res.ok || !j?.url) throw new Error(j?.error || "生成失败")
      updateNodeData(id, { url: j.url, mediaType: kind === "image" ? "image/png" : "video/mp4" })
    } catch (e) {
      setErr(e instanceof Error ? e.message : "生成失败")
    } finally {
      setGenBusy(false)
    }
  }

  return (
    // 外层容器不裁剪:端点圆球露在节点外;工具栏定位在这一层
    <div className={cn("relative", kind === "video" ? "w-[380px]" : "w-80")}>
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

      {/* 内层卡片:裁圆角、承载内容(端点在外层,不被裁) */}
      <div
        className={cn(
          "w-full cursor-grab overflow-hidden rounded-2xl border bg-card shadow-sm transition-shadow active:cursor-grabbing",
          selected ? "border-foreground shadow-md ring-1 ring-foreground/10" : "border-border",
        )}
      >
        {/* 头部 */}
        <div className="flex items-center gap-2 border-b border-border px-3 py-2">
          <HeadIcon className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
          <input
            value={d.title ?? ""}
            onChange={(e) => updateNodeData(id, { title: e.target.value })}
            placeholder={isGen ? `AI 生${cfg.label}` : `未命名${cfg.label}`}
            className="nodrag w-full bg-transparent text-xs font-medium text-ink outline-none placeholder:text-muted-foreground/50"
          />
        </div>

        {/* 媒体区 */}
        <div className="p-2">
          {genBusy ? (
            <div className="flex aspect-video w-full flex-col items-center justify-center gap-2 rounded-xl bg-background text-muted-foreground">
              <Loader2 className="h-5 w-5 animate-spin text-vermilion" />
              <span className="text-xs">生成中…{kind === "video" ? "(视频较慢,请勿关闭页面)" : ""}</span>
            </div>
          ) : d.url ? (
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
              <span className="text-xs">
                {busy ? "上传中…" : isGen ? `上传${cfg.label},或在下方用 AI 生成` : `点击上传${cfg.label}`}
              </span>
            </button>
          )}
          {err && <p className="mt-1.5 px-1 text-xs text-destructive">{err}</p>}
        </div>

        {/* 生成 composer(图片/视频节点) */}
        {isGen && (
          <div className="nodrag nowheel border-t border-border p-2.5">
            {/* 参考图条(来自连线的图片节点) */}
            {refImages.length > 0 && (
              <div className="mb-2 flex flex-wrap items-center gap-1.5">
                {refImages.map((r, i) => (
                  <span key={`${r.url}-${i}`} title={r.name} className="relative h-9 w-9 overflow-hidden rounded-lg border border-border">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={r.url} alt={r.name} className="h-full w-full object-cover" />
                    <span className="absolute left-0 top-0 flex h-3.5 w-3.5 items-center justify-center rounded-br-md bg-foreground/60 text-[8px] font-medium text-paper">
                      {i + 1}
                    </span>
                  </span>
                ))}
                <span className="text-[10px] text-muted-foreground/60">
                  {kind === "video" && mode === "i2v" ? "首帧(+尾帧)" : "参考图,提示词可用 @图片N 引用"}
                </span>
              </div>
            )}
            <textarea
              value={d.prompt ?? ""}
              onChange={(e) => updateNodeData(id, { prompt: e.target.value })}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault()
                  void generate()
                }
              }}
              rows={2}
              placeholder={inputText ? "已接入文本作提示词,可在此补充/覆盖" : `描述要生成的${cfg.label}…`}
              className="w-full resize-none bg-transparent px-1 py-0.5 text-xs leading-relaxed text-ink outline-none placeholder:text-muted-foreground/50"
            />
            {/* 参数条 */}
            <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
              {kind === "video" ? (
                <>
                  <Dropdown size="xs" value={mode} options={MODES} onChange={(v) => updateNodeData(id, { mode: v, model: undefined })} />
                  <Dropdown size="xs" value={videoModel} options={videoModels} onChange={(v) => updateNodeData(id, { model: v })} />
                  <Dropdown size="xs" value={d.aspectRatio ?? "16:9"} options={ASPECTS} onChange={(v) => updateNodeData(id, { aspectRatio: v })} />
                  <Dropdown size="xs" value={d.quality ?? "720p"} options={QUALITIES} onChange={(v) => updateNodeData(id, { quality: v })} />
                  <span className="flex items-center gap-0.5 rounded-lg border border-border bg-background px-1.5 py-1 text-[11px] text-muted-foreground">
                    <input
                      type="number"
                      min={minDur}
                      max={maxDur}
                      value={duration}
                      onChange={(e) =>
                        updateNodeData(id, {
                          duration: Math.min(maxDur, Math.max(minDur, Math.round(Number(e.target.value) || minDur))),
                        })
                      }
                      className="w-7 bg-transparent text-center outline-none"
                    />
                    s
                  </span>
                  <button
                    onClick={() => updateNodeData(id, { audio: !(d.audio ?? true) })}
                    title={(d.audio ?? true) ? "生成音频:开" : "生成音频:关"}
                    className={cn(
                      "flex h-6 w-6 items-center justify-center rounded-lg border border-border bg-background transition-colors",
                      (d.audio ?? true) ? "text-ink" : "text-muted-foreground/50",
                    )}
                  >
                    {(d.audio ?? true) ? <Volume2 className="h-3 w-3" /> : <VolumeX className="h-3 w-3" />}
                  </button>
                </>
              ) : (
                <>
                  <Dropdown size="xs" value={imageModel} options={IMAGE_MODELS} onChange={(v) => updateNodeData(id, { model: v })} />
                  <Dropdown size="xs" value={d.aspectRatio ?? "16:9"} options={ASPECTS} onChange={(v) => updateNodeData(id, { aspectRatio: v })} />
                </>
              )}
              <button
                onClick={() => void generate()}
                disabled={genBusy || (!d.prompt?.trim() && !inputText)}
                title={d.url ? `重新生成${cfg.label}` : `生成${cfg.label}`}
                className="ml-auto flex h-7 w-7 items-center justify-center rounded-full bg-ink text-paper transition-opacity hover:opacity-90 disabled:opacity-30"
              >
                {genBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ArrowUp className="h-3.5 w-3.5" />}
              </button>
            </div>
          </div>
        )}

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
      </div>

      <NodePorts />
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
