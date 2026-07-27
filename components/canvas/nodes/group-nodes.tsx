"use client"

// 组 = 「批量执行的壳」(React Flow 父节点);真正的实体是子节点:
//   assetImage(资产图节点)/ shotFrame(分镜图节点)/ shotVideo(分镜视频节点)。
// 引用关系 = 连线:资产图节点 → 引用它的脚本节点 / 分镜图节点 / 分镜视频节点(对齐 LibTV)。
// 子节点按 (scriptNodeId, assetId|shotId) 从共享缓存(storyboard-store)读数据,
// 单格生成与壳上的「整组生成」共用同一 busy 状态。

import { memo, useEffect, useState } from "react"
import { createPortal } from "react-dom"
import { NodeToolbar, Position, type NodeProps } from "@xyflow/react"
import { Check, Clapperboard, Image as ImageIcon, Images, Loader2, Sparkles, Video, X } from "lucide-react"
import { cn } from "@/lib/utils"
import { collectAssetRefs } from "@/lib/script/refs"
import type { Shot, StoryboardRecord } from "@/lib/script/types"
import { useCanvas } from "../canvas-context"
import { NodePorts } from "./node-ports"
import { HighlightArea } from "./highlight-area"
import { generateShotMedia, patchShotPrompt, useStoryboard } from "./storyboard-store"

type ShellData = { scriptNodeId?: string; kind?: "frames" | "videos"; title?: string }
type AssetNodeData = { scriptNodeId?: string; assetId?: string }
type ShotNodeData = { scriptNodeId?: string; shotId?: string }

/* ═══════════ 组壳:纯容器 + 整组批量执行 ═══════════ */

function GroupShellInner({ data, selected }: NodeProps) {
  const d = (data ?? {}) as ShellData
  const { projectId } = useCanvas()
  const { record, busy } = useStoryboard(projectId, d.scriptNodeId)
  const kind = d.kind // frames | videos | undefined(资产组)
  const [batching, setBatching] = useState(false)

  const shots = record?.shots ?? []
  const missing =
    kind === "frames"
      ? shots.filter((s) => !s.frameUrl && s.imagePrompt)
      : kind === "videos"
        ? shots.filter((s) => !s.videoUrl && s.videoPrompt)
        : []
  const done =
    kind === "frames"
      ? shots.filter((s) => s.frameUrl).length
      : kind === "videos"
        ? shots.filter((s) => s.videoUrl).length
        : (record?.assets ?? []).filter((a) => a.imageUrl).length
  const total = kind ? shots.length : (record?.assets ?? []).length

  const batchAll = async () => {
    if (!d.scriptNodeId || !kind) return
    setBatching(true)
    try {
      for (const s of missing) {
        try {
          await generateShotMedia(d.scriptNodeId, kind === "frames" ? "frame" : "video", s.id)
        } catch {
          /* 单格失败跳过继续 */
        }
      }
    } finally {
      setBatching(false)
    }
  }

  const Icon = kind === "videos" ? Clapperboard : Images
  return (
    <div
      className={cn(
        "h-full w-full rounded-2xl border-2 border-dashed bg-card/40 transition-colors",
        selected ? "border-foreground/40" : "border-border",
      )}
    >
      {kind && (
        <NodeToolbar isVisible={selected} position={Position.Top} offset={10}>
          <div className="flex items-center gap-1 rounded-xl border border-border bg-card p-1 shadow-lg">
            <button
              onClick={() => void batchAll()}
              disabled={batching || busy.size > 0 || missing.length === 0}
              className="flex h-8 items-center gap-1.5 rounded-lg px-3 text-xs font-medium text-ink transition-colors hover:bg-accent disabled:cursor-not-allowed disabled:opacity-50"
            >
              {batching ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
              {batching ? "整组生成中…" : `整组生成(${missing.length})`}
            </button>
          </div>
        </NodeToolbar>
      )}
      <div className="flex items-center gap-1.5 px-3 py-2">
        <Icon className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
        <span className="text-xs font-medium text-ink">{d.title || "组"}</span>
        <span className="ml-auto text-[11px] text-muted-foreground">
          {done}/{total}
        </span>
      </div>
      {/* 分镜图/视频组壳:左侧入端点,承接「脚本 → 壳」的数据脉络线(资产组壳无边,不需要) */}
      {kind && <NodePorts output={false} />}
    </div>
  )
}
export const GroupShellNode = memo(GroupShellInner)

/* ═══════════ 资产图节点(真正的图片节点,输出给引用方) ═══════════ */

function AssetImageInner({ data, selected }: NodeProps) {
  const d = (data ?? {}) as AssetNodeData
  const { projectId } = useCanvas()
  const { record } = useStoryboard(projectId, d.scriptNodeId)
  const asset = record?.assets.find((a) => a.id === d.assetId)

  return (
    <div className="relative w-[300px]">
      <div
        className={cn(
          "overflow-hidden rounded-xl border bg-card shadow-sm transition-shadow",
          selected ? "border-foreground ring-1 ring-foreground/10" : "border-border",
        )}
      >
        <div className="flex items-center gap-1.5 px-2.5 py-1.5">
          <ImageIcon className="h-3 w-3 shrink-0 text-muted-foreground" />
          <span className="truncate text-xs font-medium text-ink">{asset?.name ?? "资产"}</span>
          <span className="ml-auto shrink-0 text-[10px] text-muted-foreground">
            {asset?.kind === "character" ? "角色" : asset?.kind === "scene" ? "场景" : "道具"}
          </span>
        </div>
        {asset?.imageUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={asset.imageUrl} alt={asset.name} className="aspect-video w-full object-cover" />
        ) : (
          <div className="flex aspect-video items-center justify-center">
            <span className="text-[10px] text-muted-foreground/50">未生成设定图</span>
          </div>
        )}
      </div>
      {/* 输出方:右侧圆球连去引用它的节点 */}
      <NodePorts input={false} />
    </div>
  )
}
export const AssetImageNode = memo(AssetImageInner)

/* ═══════════ 分镜图 / 分镜视频 节点(单格实体,可各自生成) ═══════════ */

function ShotMediaInner({ data, selected, kind }: NodeProps & { kind: "frame" | "video" }) {
  const d = (data ?? {}) as ShotNodeData
  const { projectId } = useCanvas()
  const { record, busy } = useStoryboard(projectId, d.scriptNodeId)
  const [open, setOpen] = useState(false)
  const shot = record?.shots.find((s) => s.id === d.shotId)
  const url = kind === "frame" ? shot?.frameUrl : shot?.videoUrl
  const prompt = kind === "frame" ? shot?.imagePrompt : shot?.videoPrompt
  const isBusy = busy.has(`${kind}:${d.shotId}`)
  const label = kind === "frame" ? "分镜图" : "分镜视频"

  return (
    <div className="relative w-[300px]">
      <div
        className={cn(
          "group overflow-hidden rounded-xl border bg-card shadow-sm transition-shadow",
          selected ? "border-foreground ring-1 ring-foreground/10" : "border-border",
        )}
      >
        <div className="flex items-center gap-1.5 px-2.5 py-1.5">
          {kind === "frame" ? (
            <ImageIcon className="h-3 w-3 shrink-0 text-muted-foreground" />
          ) : (
            <Video className="h-3 w-3 shrink-0 text-muted-foreground" />
          )}
          <span className="truncate text-xs font-medium text-ink">
            {label}-#{d.shotId}
          </span>
          {url && <Check className="ml-auto h-3 w-3 shrink-0 text-sage" />}
        </div>
        <button onClick={() => setOpen(true)} className="nodrag relative block aspect-video w-full bg-background">
          {isBusy ? (
            <span className="flex h-full flex-col items-center justify-center gap-1.5 text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin text-vermilion" />
              <span className="text-[10px]">生成中…</span>
            </span>
          ) : url ? (
            kind === "frame" ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={url} alt={`${label}-#${d.shotId}`} className="h-full w-full object-cover" />
            ) : (
              <video src={url} muted playsInline preload="metadata" className="pointer-events-none h-full w-full object-cover" />
            )
          ) : (
            <span className="flex h-full flex-col items-center justify-center gap-2 px-4">
              <span className="w-full space-y-1">
                <span className="block h-1.5 w-2/3 rounded bg-muted" />
                <span className="block h-1.5 w-full rounded bg-muted" />
              </span>
              <span className="text-[10px] text-muted-foreground/50">{prompt ? "点击查看 / 生成" : "待合成提示词"}</span>
            </span>
          )}
          {/* 悬停快速生成 */}
          {!isBusy && prompt && (
            <span
              onClick={(e) => {
                e.stopPropagation()
                if (d.scriptNodeId && d.shotId) void generateShotMedia(d.scriptNodeId, kind, d.shotId).catch(() => {})
              }}
              title={url ? `重新生成${label}` : `生成${label}`}
              className="absolute right-1.5 top-1.5 flex h-6 w-6 items-center justify-center rounded-lg bg-foreground/50 text-paper opacity-0 backdrop-blur-sm transition-opacity hover:bg-foreground/70 group-hover:opacity-100"
            >
              <Sparkles className="h-3.5 w-3.5" />
            </span>
          )}
        </button>
      </div>
      <NodePorts />

      {open && shot && record && d.scriptNodeId && (
        <ShotMediaModal
          kind={kind}
          shot={shot}
          record={record}
          scriptNodeId={d.scriptNodeId}
          busy={isBusy}
          onClose={() => setOpen(false)}
        />
      )}
    </div>
  )
}
export const ShotFrameNode = memo(function ShotFrameNode(props: NodeProps) {
  return <ShotMediaInner {...props} kind="frame" />
})
export const ShotVideoNode = memo(function ShotVideoNode(props: NodeProps) {
  return <ShotMediaInner {...props} kind="video" />
})

/* ═══════════ 单格弹窗:预览 + 资产图锚定 + 提示词编辑 + 生成 ═══════════ */

function ShotMediaModal({
  kind,
  shot,
  record,
  scriptNodeId,
  busy,
  onClose,
}: {
  kind: "frame" | "video"
  shot: Shot
  record: StoryboardRecord
  scriptNodeId: string
  busy: boolean
  onClose: () => void
}) {
  const label = kind === "frame" ? "分镜图" : "分镜视频"
  const url = kind === "frame" ? shot.frameUrl : shot.videoUrl
  const promptKey = kind === "frame" ? "imagePrompt" : "videoPrompt"
  const promptVal = (kind === "frame" ? shot.imagePrompt : shot.videoPrompt) ?? ""
  const [text, setText] = useState(promptVal)
  const refs = collectAssetRefs(promptVal, record.assets)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose()
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [onClose])

  return createPortal(
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-foreground/20 p-4" onClick={onClose}>
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[88vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-xl"
      >
        <header className="flex shrink-0 items-center justify-between border-b border-border px-5 py-3.5">
          <span className="text-sm font-semibold text-ink">
            {label}-#{shot.id}
            <span className="ml-2 text-xs font-normal text-muted-foreground">
              {shot.duration ? `${shot.duration}s` : ""} · {shot.shotSize || ""}
            </span>
          </span>
          <button
            onClick={onClose}
            className="flex h-8 w-8 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-accent hover:text-ink"
          >
            <X className="h-4 w-4" />
          </button>
        </header>

        <div className="min-h-0 flex-1 space-y-4 overflow-auto px-5 py-4">
          <div className="flex aspect-video items-center justify-center overflow-hidden rounded-xl border border-border bg-background">
            {busy ? (
              <span className="flex flex-col items-center gap-2 text-muted-foreground">
                <Loader2 className="h-6 w-6 animate-spin text-vermilion" />
                <span className="text-xs">生成中…{kind === "video" ? "(视频较慢,可关闭弹窗等待)" : ""}</span>
              </span>
            ) : url ? (
              kind === "frame" ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={url} alt={`${label}-#${shot.id}`} className="h-full w-full object-contain" />
              ) : (
                <video src={url} controls className="h-full w-full" />
              )
            ) : (
              <span className="text-xs text-muted-foreground/60">还没有{label},点下方生成</span>
            )}
          </div>

          {refs.length > 0 && (
            <div>
              <p className="mb-1.5 text-xs text-muted-foreground">资产图锚定(生成时按序作为参考图下发)</p>
              <div className="space-y-1.5">
                {refs.map((r) => (
                  <div key={r.asset.id} className="flex items-center gap-2 text-xs text-ink">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={r.asset.imageUrl} alt={r.asset.name} className="h-9 w-14 rounded border border-border object-cover" />
                    <span>
                      {r.asset.kind === "character" ? "角色" : r.asset.kind === "scene" ? "场景" : "道具"}{" "}
                      <span className="font-medium">{r.asset.name}</span> 的参考图是{" "}
                      <span className="rounded bg-accent px-1.5 py-0.5 font-medium">@图片{r.slot}</span>
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div>
            <p className="mb-1.5 text-xs text-muted-foreground">
              {kind === "frame" ? "分镜图提示词" : "视频运动提示词"} · 自动保存
            </p>
            <HighlightArea
              value={text}
              names={record.assets.map((a) => a.name)}
              onChange={setText}
              onBlur={() => {
                if (text !== promptVal) void patchShotPrompt(scriptNodeId, shot.id, { [promptKey]: text } as Partial<Shot>)
              }}
              rows={kind === "frame" ? 6 : 12}
              placeholder="先在脚本工作台阶段3 合成提示词"
              className="rounded-lg border border-border bg-background focus-within:border-foreground"
            />
          </div>
        </div>

        <footer className="flex shrink-0 items-center justify-between border-t border-border px-5 py-3">
          <span className="text-[11px] text-muted-foreground">
            {kind === "video" ? `Seedance 参考图生视频 · ${shot.duration ?? 5}s · 16:9` : "GPT Image 2 · 16:9"}
          </span>
          <button
            onClick={() => void generateShotMedia(scriptNodeId, kind, shot.id).catch(() => {})}
            disabled={busy || !text.trim()}
            className="flex items-center gap-2 rounded-lg bg-ink px-4 py-2 text-sm font-medium text-paper transition-opacity hover:opacity-90 disabled:opacity-50"
          >
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
            {busy ? "生成中…" : url ? `重新生成${label}` : `生成${label}`}
          </button>
        </footer>
      </div>
    </div>,
    document.body,
  )
}
